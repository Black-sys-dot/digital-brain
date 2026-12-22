// Copies chosen pages from a notes database on your own server, over SSH, and keeps the copies up to date.
// One way only: the database is opened read-only and nothing is ever sent back. Where it is and which pages
// to take live in a private file on this computer (sync.json), not in the app.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { heldBack } from '../src/private.js';
import { localDay } from './vault.js';

const home = () => path.join(os.homedir(), '.local/share/digital-brain');
const config = () => path.join(home(), 'sync.json');
const units = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd/user');
const UNIT = 'digital-brain-sync';
const hash = (s) => createHash('sha1').update(s.trim()).digest('hex').slice(0, 16);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- HTML pages to Markdown ----
const NAMED = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, d, x, n) => (n ? NAMED[n.toLowerCase()] ?? all : (() => { try { return String.fromCodePoint(d ? +d : parseInt(x, 16)); } catch { return all; } })())).replace(/\u00a0/g, ' ');
const BLOCK = /^(p|div|h[1-6]|ul|ol|li|blockquote|pre)$/, SINGLE = /^(br|img|hr|input|wbr)$/;

export function toMarkdown(html) {
  const root = { tag: '', kids: [] }, stack = [root];
  for (const [, close, name, attrs, words] of String(html).matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>|([^<]+|<)/gi)) {
    const tag = name?.toLowerCase(), top = stack.at(-1);
    if (words !== undefined) top.kids.push(decode(words));
    else if (close) { const at = stack.findLastIndex((n) => n.tag === tag); if (at > 0) stack.length = at; }
    else { const n = { tag, kids: [], href: decode(attrs.match(/\bhref="([^"]*)"/i)?.[1] || '') }; top.kids.push(n); if (!SINGLE.test(tag)) stack.push(n); }
  }
  const mark = (text, sign) => text.split('\n').map((l) => { const m = l.match(/^(\s*)(.*?)(\s*)$/); return m[2] && !m[2].startsWith(sign) && !/^#/.test(m[2]) ? `${m[1]}${sign}${m[2]}${sign}${m[3]}` : l; }).join('\n');
  const inside = (n, depth = 0) => n.kids.map((k) => render(k, depth)).join('');
  function render(n, depth) {
    if (typeof n === 'string') return n;
    const t = n.tag;
    if (t === 'br') return '\n';
    if (t === 'hr') return '\n\n---\n\n';
    if (t === 'img') return '\n\n(picture)\n\n';
    if (t === 'script' || t === 'style') return '';
    if (t === 'ul' || t === 'ol') {
      let i = 0;
      const rows = n.kids.filter((k) => k.tag).map((k) => (k.tag === 'li' ? `${'  '.repeat(depth)}${t === 'ol' ? `${++i}.` : '-'} ${inside(k, depth + 1).trim().replace(/\n{2,}/g, '\n')}` : render(k, depth)));
      return `\n${depth ? '' : '\n'}${rows.join('\n')}${depth ? '' : '\n\n'}`;
    }
    const text = inside(n, depth);
    if (t === 'b' || t === 'strong') return mark(text, '**');
    if (t === 'i' || t === 'em') return mark(text, '*');
    if (t === 'a') return /^https?:\/\/[^\s)]+$/.test(n.href) && text.trim() && text.trim() !== n.href ? `[${text.trim().replace(/[[\]\n]/g, ' ')}](${n.href})` : text || n.href;
    if (/^h[1-6]$/.test(t)) return text.trim() ? `\n\n${'#'.repeat(+t[1])} ${text.trim().replace(/\s*\n\s*/g, ' ').replace(/^#+\s*/, '')}\n\n` : '\n\n';
    if (t === 'blockquote') return `\n\n${text.trim().split('\n').map((l) => `> ${l}`.trimEnd()).join('\n')}\n\n`;
    return BLOCK.test(t) ? `\n\n${text}\n\n` : text;
  }
  return inside(root).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---- the server ----
// Runs there through `python3 -`. mode=ro means SQLite itself refuses any change.
const REMOTE = `
import json, sqlite3, sys
from urllib.parse import quote
ask = json.loads(ASK)
db = sqlite3.connect("file:" + quote(ask["db"]) + "?mode=ro", uri=True, timeout=10)
rows = db.execute("SELECT id, parent_id, title, created_at, updated_at FROM notes WHERE deleted = 0 AND trashed_at IS NULL").fetchall()
kids = {}
for r in rows: kids.setdefault(r[1], []).append(r[0])
ids = {r[0] for r in rows}
if ask["all"]: ask["roots"] += [r[0] for r in rows if r[1] not in ids and r[0] not in ask["skip"]]
want, todo = set(), list(ask["roots"])
while todo:
    one = todo.pop()
    if one not in want: want.add(one); todo += kids.get(one, [])
pages = []
for i, parent, title, created, updated in rows:
    page = {"id": i, "parent": parent, "title": title, "created": created, "updated": updated, "want": i in want}
    if i in want and ask["have"].get(i) != updated: page["body"] = db.execute("SELECT body FROM notes WHERE id = ?", (i,)).fetchone()[0]
    pages.append(page)
json.dump({"pages": pages}, sys.stdout)
`;
function ask(cfg, roots, have) {
  const script = `ASK = ${JSON.stringify(JSON.stringify({ db: cfg.db, roots, have, all: !!cfg.all, skip: cfg.skip || [] }))}\n${REMOTE}`;
  return new Promise((resolve, reject) => {
    const p = execFile(process.env.BRAIN_SSH || 'ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', cfg.host, 'python3 -'], { timeout: 60000, maxBuffer: 128 << 20 }, (err, out, said) => {
      if (err) return reject(Object.assign(new Error(`Could not read the notes on ${cfg.host}: ${said.trim().split('\n').at(-1) || err.message}`), { offline: err.code === 255 || err.killed }));
      try { resolve(JSON.parse(out).pages); } catch { reject(new Error(`${cfg.host} sent something that is not notes`)); }
    });
    p.stdin.on('error', () => {}); // the connection failed; the callback above says why
    p.stdin.end(script);
  });
}

// ---- settings ----
export async function readSync() { try { return JSON.parse(await fs.readFile(config(), 'utf8')); } catch (err) { if (err.code === 'ENOENT') return null; throw new Error(`${config()} is damaged: ${err.message}`); } }
async function writeSync(cfg) {
  await fs.mkdir(home(), { recursive: true });
  await fs.writeFile(`${config()}.${process.pid}.new`, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  await fs.rename(`${config()}.${process.pid}.new`, config());
}
async function need() { const cfg = await readSync(); if (!cfg) throw new Error('Sync is not set up. Use: brain sync setup <ssh host> <path to notes.db>'); return cfg; }

export async function setup(host, db) {
  if (!/^[\w][\w.@-]*$/.test(host || '')) throw new Error('Which server? Give its name from ~/.ssh/config');
  if (!path.posix.isAbsolute(db || '')) throw new Error('Give the full path of the notes database on the server');
  const cfg = { roots: {}, seen: {}, ...(await readSync().catch(() => null)), host, db };
  await ask(cfg, [], {}); // only saved once it works
  await writeSync(cfg);
}
export async function choices() {
  const cfg = await need(), pages = await ask(cfg, [], {}), ids = new Set(pages.map((p) => p.id));
  const inside = (id) => pages.filter((p) => p.parent === id).reduce((n, p) => n + 1 + inside(p.id), 0);
  return pages.filter((p) => !ids.has(p.parent)).sort((a, b) => a.created - b.created).map((p) => ({ id: p.id, title: p.title.trim() || 'Untitled', inside: inside(p.id), on: !!cfg.roots[p.id] || (!!cfg.all && !cfg.skip?.includes(p.id)) }));
}
/** Every page, and every one made there later. Turning a single page off still works. */
export async function chooseAll(on) {
  const cfg = await need();
  await writeSync({ ...cfg, all: on || undefined, skip: undefined });
}
export async function choose(name, on, { category, tags } = {}) {
  const cfg = await need(), hits = (await choices()).filter((p) => p.id === name || p.title.toLowerCase() === name.trim().toLowerCase());
  if (hits.length !== 1) throw new Error(hits.length ? `Several pages are called "${name}". Use the id from: brain sync list --json` : `No top page is called "${name}". See: brain sync list`);
  const [page] = hits;
  // Everything under it is forgotten either way, so turning a page on again also brings back copies you deleted.
  for (const [id, s] of Object.entries(cfg.seen)) if (s.root === page.id) delete cfg.seen[id];
  if (on) cfg.roots[page.id] = { category, tags }; else delete cfg.roots[page.id];
  if (cfg.all) cfg.skip = [...(cfg.skip || []).filter((id) => id !== page.id), ...(on ? [] : [page.id])];
  await writeSync(cfg);
  return page.title;
}

// ---- keeping copies up to date ----
async function locked(work) {
  const lock = path.join(home(), 'sync.lock');
  await fs.mkdir(home(), { recursive: true });
  const old = await fs.stat(lock).catch(() => null);
  if (old && Date.now() - old.mtimeMs > 5 * 60000) await fs.rmdir(lock).catch(() => {});
  try { await fs.mkdir(lock); } catch (err) { if (err.code === 'EEXIST') throw new Error('A sync is already running'); throw err; }
  try { return await work(); } finally { await fs.rmdir(lock).catch(() => {}); }
}
/** Keeps trying for a while when the network is not up yet, as it is just after opening the laptop. */
export async function sync(vault, { patient = false } = {}) {
  for (let left = patient ? 6 : 0; ; left--) {
    try { return await locked(() => once(vault)); } catch (err) {
      if (left > 0 && err.offline) { await wait(Number(process.env.BRAIN_SYNC_WAIT) || 20000); continue; }
      const cfg = await readSync().catch(() => null); if (cfg) await writeSync({ ...cfg, problem: err.message }).catch(() => {});
      throw err;
    }
  }
}
async function once(vault) {
  const cfg = await need(), roots = Object.keys(cfg.roots), done = { added: [], updated: [], removed: [], kept: [], held: [] };
  if (!roots.length && !cfg.all) throw new Error('No pages are chosen yet. See: brain sync list');
  await fs.mkdir(vault.dir, { recursive: true });
  const mine = new Map((await vault.list()).filter((n) => n.extra.synced).map((n) => [String(n.extra.synced).split(' ')[0], n]));
  const have = Object.fromEntries(Object.entries(cfg.seen).filter(([id]) => cfg.seen[id].at).map(([id, s]) => [id, s.at]));
  const pages = await ask(cfg, roots, have), byId = new Map(pages.map((p) => [p.id, p]));
  if (!pages.length) throw new Error('The notes on the server look empty, so nothing here was changed');
  if (cfg.all) for (const p of pages) if (p.want && !byId.has(p.parent) && !cfg.roots[p.id]) { cfg.roots[p.id] = {}; roots.push(p.id); }
  const names = new Map(), chain = (p) => (p && !roots.includes(p.id) && byId.has(p.parent) ? [...chain(byId.get(p.parent)), p] : [p]);
  // Parents first, so the pages inside them can link to them.
  for (const p of pages.filter((x) => x.want).sort((a, b) => chain(a).length - chain(b).length || a.created - b.created)) {
    const line = chain(p), root = line[0], up = line.length > 1 ? names.get(p.parent) : null, seen = cfg.seen[p.id], note = mine.get(p.id);
    const named = p.title.replace(/\s+/g, ' ').trim() || 'Untitled', title = line.length > 1 ? `${root.title.trim() || 'Untitled'}: ${named}` : named;
    names.set(p.id, note?.title || title);
    if (p.body === undefined || (seen && !note)) continue; // nothing new, or you deleted your copy and it stays deleted
    const body = [toMarkdown(p.body), up ? `Part of [[${up}]]` : ''].filter(Boolean).join('\n\n'), mark = `${p.id} ${hash(body)}`, set = cfg.roots[root.id];
    if (note) {
      if (hash(note.body) !== String(note.extra.synced).split(' ')[1] && hash(note.body) !== hash(body)) {
        // Changed in both places: your version stays as a note of its own.
        const { synced, ...extra } = note.extra, copy = `${note.title} (my edits ${localDay()})`;
        await vault.save({ ...note, id: undefined, title: copy }, { created: note.created, extra }); done.kept.push(copy);
      }
      const fresh = note.title === seen?.title || !seen ? title : note.title; // a title you changed stays changed
      await vault.save({ ...note, title: fresh, body }, { set: { synced: mark } }); names.set(p.id, fresh); done.updated.push(fresh);
    } else {
      const saved = await vault.save({ title, body, category: set.category || 'ideas', tags: set.tags || [], source: 'Cloud notes' }, { created: localDay(new Date(p.created)), extra: { synced: mark } });
      done.added.push(title); if (heldBack(saved)) done.held.push(title);
    }
    cfg.seen[p.id] = { root: root.id, at: p.updated, title };
    await writeSync(cfg); // after each one, so an interrupted sync carries on where it stopped
  }
  for (const [id, s] of Object.entries(cfg.seen)) {
    if (byId.has(id)) continue;
    const note = mine.get(id);
    // Deleted on the server: the copy goes to the hidden .trash folder, unless you had changed it.
    if (note && hash(note.body) === String(note.extra.synced).split(' ')[1]) { await vault.remove(note.id); done.removed.push(note.title); } else if (note) done.kept.push(note.title);
    delete cfg.seen[id];
  }
  await writeSync({ ...cfg, last: new Date().toISOString(), problem: undefined, count: pages.filter((p) => p.want).length });
  return done;
}

// ---- doing it by itself ----
const systemctl = (...args) => new Promise((resolve, reject) => execFile('systemctl', ['--user', ...args], (err, out, said) => (err ? reject(new Error(said.trim() || err.message)) : resolve(out.trim()))));
/** Checks a minute after you log in, every half hour, and on waking if a check was missed. */
export async function automatic(on, command = path.join(os.homedir(), '.local/bin/brain')) {
  const f = (ext) => path.join(units(), `${UNIT}.${ext}`);
  if (!on) { await systemctl('disable', '--now', `${UNIT}.timer`).catch(() => {}); await fs.rm(f('timer'), { force: true }); await fs.rm(f('service'), { force: true }); return systemctl('daemon-reload'); }
  await need(); await fs.mkdir(units(), { recursive: true });
  await fs.writeFile(f('service'), `[Unit]\nDescription=Digital Brain: bring in changed cloud notes\n\n[Service]\nType=oneshot\nNice=10\nTimeoutStartSec=5min\nExecStart="${command.replace(/%/g, '%%')}" sync --auto\n`);
  await fs.writeFile(f('timer'), `[Unit]\nDescription=Digital Brain: check cloud notes at login and while you work\n\n[Timer]\nOnStartupSec=1min\nOnCalendar=*:0/30\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`);
  await systemctl('daemon-reload');
  return systemctl('enable', '--now', `${UNIT}.timer`);
}
