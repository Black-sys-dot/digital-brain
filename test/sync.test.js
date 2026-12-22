// Copying pages from a notes database on a server. A stand-in for ssh runs the same script on this computer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { choices, choose, chooseAll, readSync, setup, sync, toMarkdown } from '../electron/sync.js';
import { createVault } from '../electron/vault.js';

test('formatted pages become Markdown', () => {
  assert.equal(toMarkdown('<img data-media="a.webp"><p><br></p><p>One &amp; two,&nbsp; <b>bold </b>end</p><p>Three</p>'), '(picture)\n\nOne & two,  **bold** end\n\nThree');
  assert.equal(toMarkdown('## **Chapter 1**<br><br>“Hi.”<br>1 &lt; 2 &amp;lt;'), '## **Chapter 1**\n\n“Hi.”\n1 < 2 &lt;');
  assert.equal(toMarkdown('<h2>Head <b>x</b></h2><ul><li>a<ul><li>b</li></ul></li><li><b>c</b> <a href="https://x.y/z">site</a></li></ul><ol><li>one</li><li>two</li></ol><blockquote>q<br>r</blockquote>'),
    '## Head **x**\n\n- a\n  - b\n- **c** [site](https://x.y/z)\n\n1. one\n2. two\n\n> q\n> r');
  assert.equal(toMarkdown('<b>one<br>two</b><script>bad()</script> 5 < 6 <a href="javascript:x()">t</a></p>'), '**one**\n**two** 5 < 6 t');
});

test('pages come over, follow changes, and never lose anything you wrote', async (t) => {
  const box = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-sync-')), db = path.join(box, 'it\'s a?db.db'), ssh = path.join(box, 'ssh'), was = { ...process.env };
  t.after(() => { process.env.HOME = was.HOME; delete process.env.BRAIN_SSH; delete process.env.BRAIN_SYNC_WAIT; });
  await fs.writeFile(ssh, '#!/bin/sh\n[ -e "$0.down" ] && { rm "$0.down"; echo "no route" >&2; exit 255; }\nexec python3 -\n', { mode: 0o755 });
  Object.assign(process.env, { HOME: path.join(box, 'home'), BRAIN_SSH: ssh, BRAIN_SYNC_WAIT: '10' });
  const sql = (s) => execFileSync('python3', ['-c', 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.executescript(sys.argv[2]); c.commit()', db, s]);
  const page = (id, title, body, parent = null, at = 1) => sql(`INSERT OR REPLACE INTO notes VALUES ('${id}', ${parent ? `'${parent}'` : 'NULL'}, '${title}', '${body}', 1760000000000, ${at}, 0, NULL, NULL)`);
  sql('CREATE TABLE notes (id TEXT PRIMARY KEY, parent_id TEXT, title TEXT, body TEXT, created_at INTEGER, updated_at INTEGER, deleted INTEGER DEFAULT 0, icon TEXT, trashed_at INTEGER)');
  page('tale', 'The Tale', '<p>Once</p>'); page('draft', 'Draft', '<p>Twice</p>', 'tale'); page('jobs', 'Jobs', '<p>people</p>'); page('who', 'Who', 'names', 'jobs');
  const v = createVault(path.join(box, 'notes')), all = async () => Object.fromEntries((await v.list()).map((n) => [n.title, n]));
  await assert.rejects(sync(v), /not set up/); await assert.rejects(setup('-oProxyCommand=x', db)); await setup('server', db);
  await assert.rejects(sync(v), /No pages are chosen/);
  assert.deepEqual((await choices()).map((p) => [p.title, p.inside, p.on]), [['The Tale', 1, false], ['Jobs', 1, false]]);
  await choose('the tale', true, { tags: ['story'] });

  const before = await fs.readFile(db);
  assert.deepEqual((await sync(v)).added, ['The Tale', 'The Tale: Draft']);
  let n = await all(); assert.deepEqual(Object.keys(n).sort(), ['The Tale', 'The Tale: Draft'], 'pages nobody chose stay on the server');
  assert.deepEqual([n['The Tale: Draft'].body, n['The Tale'].tags, n['The Tale'].created], ['Twice\n\nPart of [[The Tale]]', ['story'], '2025-10-09']);
  assert.ok(before.equals(await fs.readFile(db)), 'the server is only read');
  let r = await sync(v); assert.deepEqual([r.added, r.updated, r.removed], [[], [], []]);

  await v.save({ ...n['The Tale'], tags: ['mine'], private: true }); page('tale', 'The Tale', '<p>Once upon</p>', null, 2);
  assert.deepEqual([(await sync(v)).updated, (await all())['The Tale'].body, (await all())['The Tale'].tags, (await all())['The Tale'].extra.private], [['The Tale'], 'Once upon', ['mine'], 'true']);

  n = await all(); await v.save({ ...n['The Tale: Draft'], body: 'my words' }); assert.deepEqual((await sync(v)).updated, [], 'your edit alone is left in peace');
  page('draft', 'Draft', '<p>Thrice</p>', 'tale', 3); r = await sync(v); n = await all();
  assert.equal(r.kept.length, 1); assert.equal(n[r.kept[0]].body, 'my words'); assert.equal(n[r.kept[0]].extra.synced, undefined); assert.match(n['The Tale: Draft'].body, /^Thrice/);

  await v.remove(n['The Tale: Draft'].id); page('draft', 'Draft', '<p>Again</p>', 'tale', 4); await sync(v); assert.equal((await all())['The Tale: Draft'], undefined, 'a copy you deleted stays deleted');
  await fs.writeFile(`${ssh}.down`, ''); await assert.rejects(sync(v), (e) => e.offline); assert.match((await readSync()).problem, /no route/);
  await fs.writeFile(`${ssh}.down`, ''); await sync(v, { patient: true }); assert.equal((await readSync()).problem, undefined, 'keeps trying until the network is up');
  await Promise.allSettled([sync(v), sync(v)]).then((x) => assert.equal(x.filter((y) => y.status === 'rejected').length, 1, 'one at a time'));

  await chooseAll(true); await choose('jobs', false); page('new', 'Made later', 'fresh'); page('kid', 'Kid', 'small', 'new');
  assert.deepEqual((await sync(v)).added, ['Made later', 'Made later: Kid'], 'new pages come by themselves, except one turned off');
  page('new2', 'Later still', 'x'); await chooseAll(false); assert.deepEqual((await sync(v)).added, []); assert.deepEqual((await choices()).filter((p) => p.on).map((p) => p.title), ['The Tale', 'Made later']);
  sql("DELETE FROM notes WHERE id IN ('new', 'kid', 'new2')"); assert.deepEqual((await sync(v)).removed.sort(), ['Made later', 'Made later: Kid']);

  sql('UPDATE notes SET trashed_at = 5'); await assert.rejects(sync(v), /look empty/); assert.ok((await all())['The Tale'], 'an empty server removes nothing');
  sql("UPDATE notes SET trashed_at = NULL WHERE id = 'jobs'"); assert.deepEqual((await sync(v)).removed, ['The Tale']); assert.equal((await all())['The Tale'], undefined);
});
