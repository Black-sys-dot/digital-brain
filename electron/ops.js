// What anyone outside the app can do with the brain. The `brain` command and the AI plug-in both use this.
// There is deliberately no way to delete or overwrite a note from here, and private notes do not exist here.
import fs from 'node:fs/promises';
import path from 'node:path';
import { connect, findNote, rank, tokens } from '../src/graph.js';
import { heldBack, isPrivate } from '../src/private.js';
import { CATEGORIES } from './vault.js';

export { CATEGORIES };
const about = (n) => [n.category, n.created, n.source && `from ${n.source}`, n.tags.length && n.tags.map((t) => `#${t}`).join(' ')].filter(Boolean).join(', ');

function snippet(n, query) {
  const want = tokens(query);
  const lines = n.body.split('\n').map((l) => l.trim()).filter(Boolean);
  const hits = (l) => { const t = new Set(tokens(l)); return want.filter((w) => t.has(w)).length; };
  const best = lines.reduce((a, b) => (hits(b) > hits(a) ? b : a), lines[0] || '');
  return best.length > 220 ? `${best.slice(0, 217)}...` : best;
}

export function createOps(vault) {
  const visible = async () => (await vault.list()).filter((n) => !heldBack(n));
  /** How many notes wait for the person to say whether agents may read them. */
  const waiting = async () => (await vault.list()).filter((n) => heldBack(n) && !isPrivate(n)).length;
  async function tags() {
    const count = new Map();
    for (const n of await visible()) for (const t of n.tags) count.set(t, (count.get(t) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  const row = (n, query) => ({ title: n.title, id: n.id, about: about(n), snippet: snippet(n, query || '') });

  async function resolve(ref, notes) {
    notes ??= await visible();
    const exact = findNote(notes, String(ref).trim().replace(/^\[\[|\]\]$/g, '').replace(/\.md$/, ''));
    if (exact) return exact;
    const part = notes.filter((n) => n.title.toLowerCase().includes(String(ref).trim().toLowerCase()));
    if (part.length === 1) return part[0];
    const near = (part.length ? part : rank(notes, String(ref)).map((r) => r.note)).slice(0, 5);
    throw new Error(`No single note is called "${ref}".${near.length ? ` Did you mean: ${near.map((n) => `"${n.title}"`).join(', ')}?` : ''}`);
  }

  async function search(query, { limit = 8, category, tag } = {}) {
    const notes = (await visible()).filter((n) => (!category || n.category === category) && (!tag || n.tags.some((t) => t.toLowerCase() === tag.toLowerCase().replace(/^#/, ''))));
    return rank(notes, query).slice(0, limit).map((r) => row(r.note, query));
  }

  async function recent({ limit = 10 } = {}) {
    const notes = await visible();
    const timed = await Promise.all(notes.map(async (n) => ({ n, at: await fs.stat(path.join(vault.dir, `${n.id}.md`)).then((s) => s.mtimeMs, () => 0) })));
    return timed.sort((a, b) => b.at - a.at).slice(0, limit).map((x) => row(x.n));
  }

  function linksOf(note, notes) {
    return connect(notes).filter((l) => l.a === note.id || l.b === note.id)
      .sort((x, y) => (x.kind === y.kind ? y.score - x.score : x.kind === 'yours' ? -1 : 1))
      .map((l) => ({ title: notes.find((n) => n.id === (l.a === note.id ? l.b : l.a)).title, why: l.kind === 'yours' ? 'linked in the notes' : `both mention ${l.shared.join(', ')}` }));
  }

  async function read(ref) {
    const notes = await visible();
    const n = await resolve(ref, notes);
    return { ...n, about: about(n), file: path.join(vault.dir, `${n.id}.md`), links: linksOf(n, notes) };
  }

  async function add({ title, body, category, tags, source, link }) {
    if (category && !CATEGORIES.includes(category)) throw new Error(`Category must be one of: ${CATEGORIES.join(', ')}`);
    await fs.mkdir(vault.dir, { recursive: true });
    const note = await vault.save({ title, body, category, tags, source, link });
    const notes = await visible();
    return { ...note, file: path.join(vault.dir, `${note.id}.md`), links: linksOf(notes.find((n) => n.id === note.id) || note, notes) };
  }

  async function append(ref, text) {
    if (!String(text || '').trim()) throw new Error('There is no text to add');
    const n = await resolve(ref);
    await vault.append(n.id, text);
    return n;
  }

  /** Asks the running app to light up notes. The app removes the file once it has seen it. */
  async function show(ids, label) {
    const file = path.join(vault.dir, '.show.json');
    await fs.writeFile(`${file}.tmp`, JSON.stringify({ ids, label }));
    await fs.rename(`${file}.tmp`, file);
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (!(await fs.access(file).then(() => true, () => false))) return;
    }
    await fs.rm(file, { force: true });
    throw new Error('Digital Brain is not open, so there is nothing to show it in');
  }

  return { waiting, tags, resolve, search, recent, read, add, append, show };
}

export const text = {
  waiting: (n) => (n ? `\n\n(${n} ${n === 1 ? 'note is' : 'notes are'} held back because ${n === 1 ? 'it' : 'they'} may contain a password or key. The user can review ${n === 1 ? 'it' : 'them'} in Digital Brain under Settings.)` : ''),
  rows: (rows, none = 'Nothing in the brain matches that.') => (rows.length ? rows.map((r, i) => `${i + 1}. ${r.title}\n   ${r.about}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n') : none),
  note: (n) => [`# ${n.title}`, n.about, ...(n.link ? [n.link] : []), `File: ${n.file}`, '', n.body || '(empty note)', ...(n.links.length ? ['', 'Connected notes:', ...n.links.map((l) => `- ${l.title} (${l.why})`)] : [])].join('\n'),
  added: (n) => `Added "${n.title}" to ${n.category}.${n.links.length ? ` Connected to: ${n.links.map((l) => l.title).join(', ')}.` : ''}\nFile: ${n.file}`,
};
