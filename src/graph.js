// Pure functions: how notes connect, and where they sit. No 3D or DOM in here.
export const CATS = {
  projects:      { name: 'Projects',       color: '#38c6ff', hub: [-36, 3, 34] },
  research:      { name: 'Research',       color: '#ff5fc8', hub: [-40, 24, -14] },
  ideas:         { name: 'Ideas',          color: '#2ff0b0', hub: [31, 21, 36] },
  conversations: { name: 'Conversations',  color: '#ff8a4c', hub: [44, -9, -4] },
  reflections:   { name: 'Reflections',    color: '#ffe14d', hub: [12, 43, -16] },
  knowledge:     { name: 'Knowledge Base', color: '#8f7bff', hub: [-6, 1, -54] },
};

const STOP = new Set(('a an and are as at be been but by can could did do does for from get got had has have how i if in into is it its just like ' +
  'may me more most my no not of on one only or other our out over so some than that the their them then there these they this those to too up us use used ' +
  'very was way we were what when where which while who why will with would you your about after all also any because before being between both each even ' +
  'every few first make made many much need new now off own same should still such take thing through time under until want well without yes sample note notes').split(' '));

const stem = (w) => (w.length > 4 ? w.replace(/(?:ies)$/, 'y').replace(/([^s])s$/, '$1') : w);
export const tokens = (s) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2 && !STOP.has(w)).map(stem).filter((w) => !STOP.has(w));
const key = (a, b) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

export function wikiLinks(body) {
  return [...body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].trim());
}
export function findNote(notes, ref) {
  const r = ref.toLowerCase();
  return notes.find((n) => n.id.toLowerCase() === r || n.title.toLowerCase() === r);
}

/** Links you wrote with [[Title]], plus links found by comparing wording (TF-IDF cosine). */
export function connect(notes, { perNote = 3, threshold = 0.1 } = {}) {
  const links = new Map();
  for (const n of notes) {
    for (const ref of wikiLinks(n.body)) {
      const to = findNote(notes, ref);
      if (to && to !== n) links.set(key(n.id, to.id), { a: n.id, b: to.id, kind: 'yours', score: 1, shared: [] });
    }
  }
  const df = new Map();
  const vecs = notes.map((n) => {
    const v = new Map();
    const add = (s, w) => tokens(s).forEach((t) => v.set(t, (v.get(t) || 0) + w));
    if (!/^daily-\d/.test(n.id)) add(n.title, 2.5); // daily pages would all link to each other by name
    n.tags.forEach((t) => add(t, 3)); add(n.body.replace(/https?:\S+/g, ' '), 1);
    for (const t of v.keys()) df.set(t, (df.get(t) || 0) + 1);
    return v;
  });
  for (const v of vecs) {
    let len = 0;
    for (const [t, f] of v) { const w = (1 + Math.log(f)) * Math.log(1 + notes.length / df.get(t)); v.set(t, w); len += w * w; }
    len = Math.sqrt(len) || 1;
    for (const [t, w] of v) v.set(t, w / len);
  }
  const best = notes.map(() => []);
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) {
    const [s, l] = vecs[i].size < vecs[j].size ? [vecs[i], vecs[j]] : [vecs[j], vecs[i]];
    let score = 0; const shared = [];
    for (const [t, w] of s) { const o = l.get(t); if (o) { score += w * o; shared.push([t, w * o]); } }
    if (score < threshold) continue;
    const words = shared.sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => x[0]);
    best[i].push({ i, j, score, words }); best[j].push({ i, j, score, words });
  }
  for (const list of best) {
    for (const { i, j, score, words } of list.sort((x, y) => y.score - x.score).slice(0, perNote)) {
      const k = key(notes[i].id, notes[j].id);
      if (!links.has(k)) links.set(k, { a: notes[i].id, b: notes[j].id, kind: 'found', score, shared: words });
    }
  }
  return [...links.values()];
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Deterministic: the same notes always land in the same place. */
export function layout(notes, links, { keepOut = 30, steps = 140 } = {}) {
  // A category with many notes gets more room, and uses its middle too.
  const count = {}; for (const n of notes) count[n.category] = (count[n.category] || 0) + 1;
  const pts = notes.map((n) => {
    const room = Math.min(2, Math.max(1, Math.cbrt(count[n.category] / 14)));
    const hub = CATS[n.category].hub;
    const u = hash(n.id) * 2 - 1, th = hash(n.id + '~') * Math.PI * 2, r = 9 + hash(n.id + '!') ** (1 / room) * (16 * room - 9);
    const s = Math.sqrt(1 - u * u);
    return { hub, want: r, p: [hub[0] + Math.cos(th) * s * r, hub[1] + u * r * 0.8, hub[2] + Math.sin(th) * s * r] };
  });
  const at = new Map(notes.map((n, i) => [n.id, i]));
  for (let step = 0; step < steps; step++) {
    const cool = 1 - step / steps;
    const move = pts.map(() => [0, 0, 0]);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const d = [0, 1, 2].map((k) => pts[i].p[k] - pts[j].p[k]);
      const l = Math.hypot(...d) || 0.01;
      if (l > 9) continue;
      for (let k = 0; k < 3; k++) { const f = (d[k] / l) * (9 - l) * 0.22; move[i][k] += f; move[j][k] -= f; }
    }
    for (const { a, b } of links) {
      const i = at.get(a), j = at.get(b);
      for (let k = 0; k < 3; k++) { const f = (pts[j].p[k] - pts[i].p[k]) * 0.004; move[i][k] += f; move[j][k] -= f; }
    }
    pts.forEach((q, i) => {
      const d = q.p.map((v, k) => v - q.hub[k]);
      const l = Math.hypot(...d) || 0.01;
      const pull = (q.want - l) * 0.12;
      for (let k = 0; k < 3; k++) q.p[k] += ((d[k] / l) * pull + move[i][k]) * cool;
      const c = Math.hypot(...q.p) || 0.01;
      if (c < keepOut) for (let k = 0; k < 3; k++) q.p[k] *= keepOut / c;
    });
  }
  return new Map(notes.map((n, i) => [n.id, pts[i].p]));
}

export function search(notes, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return notes.map((n) => {
    const t = n.title.toLowerCase(), g = n.tags.join(' ').toLowerCase();
    const rest = `${n.body} ${n.source} ${CATS[n.category].name}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      const s = (t.startsWith(w) ? 6 : t.includes(w) ? 4 : 0) + (g.includes(w) ? 3 : 0) + (rest.includes(w) ? 1 : 0);
      if (!s) return null;
      score += s;
    }
    return { note: n, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.note.title.localeCompare(b.note.title)).map((r) => r.note);
}

/** Ranks notes against a plain-language question (BM25): not every word has to match, rare words count most. */
export function rank(notes, question) {
  const want = [...new Set(tokens(question))];
  const words = want.length ? want : [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])];
  if (!words.length || !notes.length) return [];
  const docs = notes.map((n) => {
    const tf = new Map(); let size = 0;
    const add = (s, w) => (want.length ? tokens(s) : s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).forEach((t) => { tf.set(t, (tf.get(t) || 0) + w); size += w; });
    add(n.title, 3); add(n.tags.join(' '), 3); add(`${n.source} ${n.category}`, 1); add(n.body, 1);
    return { n, tf, size };
  });
  const mean = docs.reduce((s, d) => s + d.size, 0) / docs.length || 1;
  // A longer form of the word counts too, so "sleep" also finds "sleeping".
  const count = (tf, w) => { let c = tf.get(w) || 0; if (w.length > 3) for (const [t, f] of tf) if (t !== w && t.startsWith(w)) c += f * 0.6; return c; };
  const score = new Map(docs.map((d) => [d, 0]));
  for (const w of words) {
    const hits = docs.map((d) => [d, count(d.tf, w)]).filter(([, c]) => c);
    const idf = Math.log(1 + (docs.length - hits.length + 0.5) / (hits.length + 0.5));
    for (const [d, c] of hits) score.set(d, score.get(d) + (idf * c * 2.2) / (c + 1.2 * (0.25 + (0.75 * d.size) / mean)));
  }
  return docs.filter((d) => score.get(d) > 0).sort((a, b) => score.get(b) - score.get(a)).map((d) => ({ note: d.n, score: score.get(d) }));
}
