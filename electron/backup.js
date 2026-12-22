// One copy of the notes folder per day, taken before you start changing things. Restoring never overwrites a note.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { localDay, parseNote } from './vault.js';

const DAYS = 14, MONTHS = 12;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function createBackups(root, vault) {
  // Each notes folder has its own set, so pointing the app somewhere else never mixes them.
  const base = path.join(root, `${path.basename(vault.dir).replace(/[^\w-]+/g, '-')}-${createHash('sha1').update(path.resolve(vault.dir)).digest('hex').slice(0, 8)}`);
  const names = async (dir) => (await fs.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.md') && !f.startsWith('.')).sort();
  const days = async () => (await fs.readdir(base).catch(() => [])).filter((d) => DAY.test(d)).sort().reverse();
  const readAll = async (dir) => new Map(await Promise.all((await names(dir)).map(async (f) => [f.slice(0, -3), await fs.readFile(path.join(dir, f), 'utf8')])));
  const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
  const folder = (day) => { if (!DAY.test(day)) throw new Error('There is no such backup'); return path.join(base, day); };

  async function snapshot(day = localDay()) {
    const have = await days();
    if (have.includes(day)) return false;
    const notes = await readAll(vault.dir);
    if (!notes.size || (have[0] && same(notes, await readAll(folder(have[0]))))) return false; // nothing to save, or nothing new
    await fs.mkdir(base, { recursive: true, mode: 0o700 });
    const tmp = path.join(base, `.${day}.${process.pid}`);
    await fs.rm(tmp, { recursive: true, force: true }); await fs.mkdir(tmp, { mode: 0o700 });
    for (const [id, text] of notes) await fs.writeFile(path.join(tmp, `${id}.md`), text, { mode: 0o600 });
    await fs.rename(tmp, folder(day)); // appears whole or not at all
    // Keep the last two weeks, then the first of each month for a year.
    const all = await days(), keep = new Set(all.slice(0, DAYS)), months = new Map();
    for (const d of all) months.set(d.slice(0, 7), d);
    [...months.values()].slice(0, MONTHS).forEach((d) => keep.add(d));
    for (const d of all) if (!keep.has(d)) await fs.rm(folder(d), { recursive: true });
    return true;
  }

  async function changes(day) {
    const then = await readAll(folder(day)), now = await readAll(vault.dir);
    return [...then].filter(([id, text]) => now.get(id) !== text).map(([id, text]) => ({ id, title: parseNote(id, text).title, state: now.has(id) ? 'changed' : 'missing' }))
      .sort((a, b) => b.state.localeCompare(a.state) || a.title.localeCompare(b.title));
  }
  async function list() { return Promise.all((await days()).map(async (day) => ({ day, notes: (await names(folder(day))).length }))); }

  async function restore(day, id) {
    if ((await changes(day)).every((c) => c.id !== id)) throw new Error('That note is the same as today’s');
    const text = await fs.readFile(path.join(folder(day), `${id}.md`), 'utf8');
    try { await fs.writeFile(path.join(vault.dir, `${id}.md`), text, { flag: 'wx' }); return id; } catch (err) { if (err.code !== 'EEXIST') throw err; }
    const old = parseNote(id, text); // still there but different: bring the old one back beside it
    return (await vault.save({ ...old, id: undefined, title: `${old.title} (${day})` }, { created: old.created, extra: old.extra })).id;
  }
  return { dir: base, snapshot, list, changes, restore };
}
