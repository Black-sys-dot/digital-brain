// Private notes, the password check, backups and imports.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { createBackups } from '../electron/backup.js';
import { createImporter, toNotes } from '../electron/import.js';
import { createOps } from '../electron/ops.js';
import { createVault, localDay, parseNote } from '../electron/vault.js';
import { readZip } from '../electron/zip.js';
import { secretIn } from '../src/private.js';

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), 'brain-safe-'));
const FAKE = { key: `gh${'p_'}${'a1B2'.repeat(9)}`, card: ['4111', '1111', '1111', '1111'].join(' '), id: ['2341', '2341', '2346'].join(' ') };

test('the check spots passwords, keys and numbers, and leaves ordinary notes alone', () => {
  for (const bad of ['wifi password: Tiger#2024', 'Password = hunter22', 'my password is abc123xyz', 'api key: 9f8e7d6c5b', FAKE.key, `card ${FAKE.card}`, `aadhaar ${FAKE.id}`, 'ATM pin 4821', `postgres://me:${'s3cret'}@host/db`, 'door code: 5512',
    'seed phrase\nabandon ability able about above absent absorb abstract absurd abuse access accident']) assert.ok(secretIn(bad), bad);
  for (const fine of ['Change your password every year', 'The password is important for security', 'Password: never reuse one across sites', 'Meeting at 10:30, call 9876543210', 'Pinned the 2024 roadmap', 'Order 1234 5678 9012 3456', 'Login: use the new page to sign in', 'The secret is to keep going', 'token limits and pricing', 'Build 20261222143015']) assert.equal(secretIn(fine), null, fine);
});

test('agents never see private notes, or risky ones nobody has checked yet', async () => {
  const v = createVault(await temp()), ops = createOps(v);
  await v.save({ title: 'Garden plan', body: 'tomatoes zebra', tags: ['plants'] });
  await v.save({ title: 'Diary zebra', body: 'zebra [[Garden plan]]', tags: ['hush'], private: true });
  const risky = await v.save({ title: 'Router zebra', body: 'zebra\npassword: Tiger#2024', tags: ['hush'] });
  const seen = async () => JSON.stringify([await ops.search('zebra', { limit: 30 }), await ops.recent({ limit: 30 }), await ops.tags(), await ops.read('Garden plan'), await ops.add({ title: 'Zebra', body: 'zebra tomatoes' })]);
  const all = await seen(); assert.ok(!/Diary|Router|Tiger|hush/.test(all), all);
  for (const t of ['Diary zebra', 'Router zebra', risky.id]) { await assert.rejects(ops.read(t), (e) => !/Diary|Router/.test(e.message.replace(`"${t}"`, ''))); await assert.rejects(ops.append(t, 'x')); }
  assert.equal(await ops.waiting(), 1);
  await v.setPrivate(risky.id, false); assert.equal(await ops.waiting(), 0); assert.match((await ops.read('Router zebra')).body, /Tiger/);
  await v.setPrivate(risky.id, true); await assert.rejects(ops.read('Router zebra'));
});

test('marking private changes one line and nothing else, and survives editing', async () => {
  const dir = await temp(), v = createVault(dir), file = path.join(dir, 'x.md');
  const odd = '---\ntitle: X\nnested:\n  deep: 1\nprivate:\n  - a\naliases: [p, q]\n---\n\nBody --- here\n';
  await fs.writeFile(file, odd); await v.setPrivate('x', true);
  assert.equal(await fs.readFile(file, 'utf8'), '---\ntitle: X\nnested:\n  deep: 1\naliases: [p, q]\nprivate: true\n---\n\nBody --- here\n');
  await fs.writeFile(file, 'no header'); await v.setPrivate('x', true); assert.deepEqual([parseNote('x', await fs.readFile(file, 'utf8')).body, parseNote('x', await fs.readFile(file, 'utf8')).extra.private], ['no header', 'true']);
  await v.save({ id: 'x', title: 'New', body: 'b' }); assert.equal((await v.list())[0].extra.private, 'true');
  await v.save({ id: 'x', title: 'New', body: 'b', private: false }); assert.equal((await v.list())[0].extra.private, 'false');
});

test('today collects lines on one page', async () => {
  const v = createVault(await temp()), at = new Date(2026, 0, 5, 0, 7);
  await Promise.all(['one', 'two\nlines', 'three'].map((t) => v.today(t, at)));
  const [n, ...more] = await v.list(); assert.equal(more.length, 0); assert.equal(n.id, 'daily-2026-01-05'); assert.equal(n.created, '2026-01-05');
  assert.deepEqual(n.body.split('\n').sort(), ['- 00:07 one', '- 00:07 three', '- 00:07 two lines']);
});

test('backups: one a day, only when something changed, thinned out over time', async () => {
  const v = createVault(await temp()), b = createBackups(await temp(), v);
  assert.equal(await b.snapshot('2026-01-01'), false, 'nothing to copy');
  const a = await v.save({ title: 'A', body: '1' });
  assert.equal(await b.snapshot('2026-01-01'), true); assert.equal(await b.snapshot('2026-01-01'), false); assert.equal(await b.snapshot('2026-01-02'), false, 'nothing new');
  for (let i = 0; i < 80; i++) { await v.save({ ...a, body: `v${i}` }); await b.snapshot(localDay(new Date(2026, 0, 3 + i))); }
  const days = (await b.list()).map((d) => d.day); assert.equal(days.length, 17, 'two weeks and the first of three months'); for (const d of ['2026-01-01', '2026-02-01', '2026-03-01']) assert.ok(days.includes(d), d);
});

test('restoring brings notes back without overwriting anything', async () => {
  const v = createVault(await temp()), b = createBackups(await temp(), v);
  const gone = await v.save({ title: 'Gone', body: 'keep me', private: true }), edited = await v.save({ title: 'Edited', body: 'before' }); await v.save({ title: 'Same', body: 'x' });
  await b.snapshot('2026-01-01'); await v.remove(gone.id); await v.save({ ...edited, body: 'after' });
  assert.deepEqual((await b.changes('2026-01-01')).map((c) => [c.title, c.state]), [['Gone', 'missing'], ['Edited', 'changed']]);
  await b.restore('2026-01-01', gone.id); await b.restore('2026-01-01', edited.id);
  const now = Object.fromEntries((await v.list()).map((n) => [n.title, n])); assert.equal(now.Gone.body, 'keep me'); assert.equal(now.Gone.extra.private, 'true'); assert.equal(now.Edited.body, 'after'); assert.equal(now['Edited (2026-01-01)'].body, 'before');
  await assert.rejects(b.restore('../../etc', 'x')); await assert.rejects(b.restore('2026-01-01', '../x'));
});

/** Builds a zip the way ordinary tools do. */
function zip(files) {
  const body = [], dir = []; let at = 0;
  for (const [name, data, store] of files) {
    const n = Buffer.from(name), raw = Buffer.from(data), p = store ? raw : deflateRawSync(raw), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(n.length, 26); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(store ? 0 : 8, 10); c.writeUInt32LE(p.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    body.push(l, n, p); dir.push(c, n); at += 30 + n.length + p.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...body, d, e]);
}

test('a Notion export, zip inside zip, becomes linked notes', async () => {
  const A = 'a'.repeat(32), B = 'b'.repeat(32), v = createVault(await temp()), from = path.join(await temp(), 'Export.zip');
  const inner = zip([[`Work ${B}/Trip plan ${A}.md`, `# Trip plan for the long summer\n\nTags: travel, fun\nCreated: March 4, 2025 9:10 AM\nStatus: Open\n\nSee [Budget](Budget%20${B}.md) and ![x](pic.png)`], [`Work ${B}/Budget ${B}.md`, '# Budget\n\nbank password: Tiger#2024', true], ['pic.png', 'zz']]);
  await fs.writeFile(from, zip([['Part-1.zip', inner, true]]));
  const im = createImporter(v), found = await im.look(from);
  assert.deepEqual(found.notes.map((n) => [n.title, n.category, n.folder, n.risk]), [['Trip plan for the long summer', 'projects', 'Work', null], ['Budget', 'projects', 'Work', 'a password']]);
  assert.deepEqual(await im.run([0, 1, 1, 9]), { added: 2, hidden: 1 });
  const [bud, trip] = await v.list(); assert.equal(bud.extra.private, 'true');
  assert.deepEqual([trip.tags, trip.created, trip.source, trip.body], [['travel', 'fun'], '2025-03-04', 'Notion', 'Status: Open\n\nSee [[Budget]] and (image: x)']);
  assert.ok((await im.look(from)).notes.every((n) => n.already));
});

test('an Obsidian-style folder keeps its links, tags and dates, and skips what is not a note', async () => {
  const dir = await temp(), v = createVault(await temp());
  await fs.mkdir(path.join(dir, '.obsidian')); await fs.mkdir(path.join(dir, 'Daily notes'));
  await fs.writeFile(path.join(dir, '.obsidian', 'x.md'), 'no'); await fs.writeFile(path.join(dir, 'pic.png'), 'no'); await fs.writeFile(path.join(dir, 'empty.md'), '');
  await fs.writeFile(path.join(dir, 'Daily notes', 'Monday.md'), '---\ndate: 2024-05-06\naliases: [m]\n---\n# Another heading\n#mood/good see [[Folder/Big Idea#part|that]] and ![[a.png]] #ffffff');
  await fs.writeFile(path.join(dir, 'Big Idea.txt'), 'plain text');
  const { notes } = await createImporter(v).look(dir); assert.deepEqual(notes.map((n) => [n.title, n.category]).sort(), [['Big Idea', 'ideas'], ['Monday', 'reflections']]);
  const [m] = toNotes([{ name: 'Daily notes/Monday.md', text: await fs.readFile(path.join(dir, 'Daily notes', 'Monday.md'), 'utf8') }], 'Vault');
  assert.deepEqual([m.created, m.tags, m.body], ['2024-05-06', ['mood/good'], '# Another heading\n#mood/good see [[Big Idea|that]] and (attachment: a.png) #ffffff']);
  await assert.rejects(createImporter(v).look(v.dir));
});

test('broken or hostile zips are refused', () => {
  const all = () => true, no = () => {};
  assert.throws(() => readZip(Buffer.from('hello, this is not a zip at all'), all, no)); assert.throws(() => readZip(Buffer.alloc(0), all, no));
  const z = zip([['a.md', 'x'.repeat(5000)]]); z.writeUInt32LE(10, z.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24); assert.throws(() => readZip(z, all, no), 'lies about its size');
});

test('a quick thought becomes a title, text and tags', async () => {
  const { readThought } = await import('../src/thought.js');
  assert.deepEqual(readThought('Call the bank #errand #money'), { title: 'Call the bank', body: '', tags: ['errand', 'money'] });
  assert.deepEqual(readThought('# Trip\nPack bags\n\nBuy tickets'), { title: 'Trip', body: 'Pack bags\n\nBuy tickets', tags: [] });
  const long = 'What if the island had a lighthouse that points at whichever note you opened last, so you can find it again?', t = readThought(long);
  assert.ok(t.title.length <= 61 && t.title.endsWith('…')); assert.equal(t.body, long);
  assert.equal(readThought('   ').title, ''); assert.equal(readThought('#idea').title, 'idea');
});

test('the sun follows the clock without jumps', async () => {
  const { daylight } = await import('../src/scene/day.js');
  assert.deepEqual([0, 3, 12, 22].map((h) => daylight(h).sun), [0, 0, 1, 0]); assert.equal(daylight(12).gold, 0); assert.ok(daylight(18).gold > 0.8);
  for (let h = 0; h < 24; h += 0.05) { const a = daylight(h), b = daylight((h + 0.05) % 24); assert.ok(Math.abs(a.sun - b.sun) < 0.06 && Math.abs(a.gold - b.gold) < 0.1, `jump at ${h}`); }
});
