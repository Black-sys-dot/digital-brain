import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVault, parseNote, formatNote } from '../electron/vault.js';
import { connect, layout, search } from '../src/graph.js';

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), 'brain-'));
const note = (id, title, body = '', tags = [], category = 'ideas') => ({ id, title, body, tags, category, source: '' });

test('a note survives being written and read back', () => {
  const n = { title: 'Why: "quotes" & colons', category: 'ideas', tags: ['a b', 'c'], source: 'Gmail', link: 'https://x.y/?a=1#b', created: '2026-01-02', extra: { status: 'open', people: ['Al', 'Bo'] }, body: 'Hi\n\n---\n\nthere' };
  assert.deepEqual(parseNote('x', formatNote(n)), { id: 'x', ...n });
});

test('files written by other tools are understood', () => {
  const n = parseNote('my-file', '---\ntags:\n  - one\n  - "#two"\ncategory: nonsense\n---\nBody');
  assert.deepEqual([n.title, n.tags, n.category, n.body], ['my file', ['one', 'two'], 'knowledge', 'Body']);
  assert.deepEqual(parseNote('t', '---\ntags: [x, y]\n---\n').tags, ['x', 'y']);
  assert.equal(parseNote('plain', 'no header').body, 'no header');
});

test('vault saves, edits, never overwrites a same-titled note, and removes', async () => {
  const v = createVault(await temp());
  const a = await v.save({ title: 'Same', category: 'ideas', body: '1' });
  const b = await v.save({ title: 'Same', category: 'ideas', body: '2' });
  assert.notEqual(a.id, b.id);
  await v.save({ ...a, title: 'Renamed' });
  assert.deepEqual((await v.list()).map((n) => n.title).sort(), ['Renamed', 'Same']);
  await v.remove(a.id);
  assert.equal((await v.list()).length, 1);
  await assert.rejects(v.save({ title: '  ' }));
});

test('note ids cannot escape the folder', async () => {
  const v = createVault(await temp());
  for (const id of ['../x', '/etc/x', 'a/b', '..', 'a\\b']) await assert.rejects(async () => v.save({ id, title: 't' }));
});

test('samples seed only an empty folder and clear without touching real notes', async () => {
  const from = await temp(), v = createVault(await temp());
  await fs.writeFile(path.join(from, 's.md'), '---\ntitle: S\nsample: true\n---\nx');
  assert.equal(await v.seed(from), true);
  assert.equal(await v.seed(from), false);
  await v.save({ title: 'Mine' });
  assert.equal(await v.clearSamples(), 1);
  assert.deepEqual((await v.list()).map((n) => n.title), ['Mine']);
});

test('connections: written links win, similar notes are found, unrelated are not', () => {
  const ns = [
    note('a', 'Brain energy', 'The brain runs on twenty watts. See [[Sourdough]].', ['brain', 'energy']),
    note('b', 'Data center energy', 'Energy for one brain versus a data center in watts', ['energy']),
    note('c', 'Sourdough', 'Flour water salt', ['baking']),
    note('d', 'Guitar chords', 'Fingerpicking patterns', ['music']),
  ];
  const ls = connect(ns);
  const kind = (x, y) => ls.find((l) => [l.a, l.b].sort().join() === [x, y].sort().join())?.kind;
  assert.equal(kind('a', 'c'), 'yours');
  assert.equal(kind('a', 'b'), 'found');
  assert.equal(kind('c', 'd'), undefined);
});

test('layout is stable, finite and keeps clear of the island', () => {
  const ns = Array.from({ length: 80 }, (_, i) => note(`n${i}`, `N${i}`));
  const p = layout(ns, []);
  assert.deepEqual([...p], [...layout(ns, [])]);
  for (const v of p.values()) assert.ok(Math.hypot(...v) >= 26.9 && v.every(Number.isFinite));
});

test('search needs every word and ranks titles first', () => {
  const ns = [note('a', 'Lamp', 'a brain'), note('b', 'Brain lamp')];
  assert.deepEqual(search(ns, 'brain lamp').map((n) => n.id), ['b', 'a']);
  assert.deepEqual(search(ns, 'brain zebra'), []);
});

test('a note is kept, not lost, when the system trash is unavailable', async () => {
  const dir = await temp(), v = createVault(dir, async () => { throw new Error('no trash'); });
  const n = await v.save({ title: 'Keep me', body: 'x' });
  await v.remove(n.id);
  assert.equal((await v.list()).length, 0);
  assert.equal((await fs.readdir(path.join(dir, '.trash'))).length, 1);
  await assert.rejects(v.remove('never-existed'));
});
