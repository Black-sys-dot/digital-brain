// The doors other programs use: the command, the AI tools, and the agents' own settings files.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { build } from 'rolldown';
import config from '../rolldown.cli.js';
import { rank } from '../src/graph.js';
import { installCommand } from '../electron/command.js';
import { createVault } from '../electron/vault.js';

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), 'brain-out-'));
const note = (title, body = '', more = {}) => ({ id: title.toLowerCase().replace(/\W+/g, '-'), title, body, category: 'ideas', tags: [], source: '', link: '', created: '2026-01-01', extra: {}, ...more });
let script;
before(async () => { script = path.join(await temp(), 'brain.mjs'); await build({ ...config, output: { ...config.output, file: script } }); });
const brain = (env, args, input) => new Promise((resolve) => {
  const p = execFile(process.execPath, [script, ...args], { env: { ...process.env, CLAUDECODE: '', ...env } }, (err, out, errOut) => resolve({ code: err?.code ?? 0, out, err: errOut }));
  p.stdin.end(input ?? '');
});

test('plain questions find the right note even when not every word matches', () => {
  const notes = [note('Tax forms'), note('Better sleep', 'Going to bed early helps'), note('Garden', 'water the plants')];
  assert.equal(rank(notes, 'what did I write about sleeping early?')[0].note.title, 'Better sleep');
  assert.deepEqual(rank(notes, 'zebra'), []);
  assert.deepEqual(rank(notes, ''), []);
});

test('the command adds, finds, reads and extends notes', async () => {
  const env = { BRAIN_DIR: path.join(await temp(), 'new') };
  assert.equal((await brain(env, ['add', 'First idea', '--tags', 'x, y', '--category', 'ideas'], '- a list line\n')).code, 0);
  assert.equal((await brain(env, ['append', 'first idea', '- more text'])).code, 0);
  const n = JSON.parse((await brain(env, ['read', 'First idea', '--json'])).out);
  assert.deepEqual([n.body.split(/\n+/), n.tags], [['- a list line', '- more text'], ['x', 'y']]);
  assert.match((await brain(env, ['search', 'list'])).out, /First idea/);
  for (const bad of [['read', 'nothing'], ['nonsense'], ['add', 'x', '--category', 'wrong'], ['search', 'x', '--limit', '0'], ['read', '../../etc/passwd']]) {
    const r = await brain(env, bad); assert.equal(r.code, 1, bad.join(' ')); assert.match(r.err, /^brain: /);
  }
});

test('programs adding the same title at the same moment all keep their note', async () => {
  const dir = await temp();
  await Promise.all(Array.from({ length: 6 }, (_, i) => brain({ BRAIN_DIR: dir }, ['add', 'Same', `text ${i}`])));
  assert.deepEqual((await createVault(dir).list()).map((n) => n.body).sort(), [0, 1, 2, 3, 4, 5].map((i) => `text ${i}`));
});

for (const mode of ['legacy', 'auto']) test(`AI tools work over MCP (${mode})`, async () => {
  const dir = path.join(await temp(), 'not made yet');
  const client = new Client({ name: 'claude-code', version: '1' }, { versionNegotiation: { mode } });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [script, 'mcp'], env: { ...process.env, BRAIN_DIR: dir } }));
  try {
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ['add_note', 'append_to_note', 'read_note', 'recent_notes', 'search_brain', 'show_in_brain']);
    const call = (name, args) => client.callTool({ name, arguments: args });
    assert.match((await call('recent_notes', {})).content[0].text, /empty/);
    await call('add_note', { title: 'From an agent', body: 'hello there' });
    assert.equal((await createVault(dir).list())[0].source, 'Claude Code');
    assert.match((await call('search_brain', { query: 'hello' })).content[0].text, /From an agent/);
    const missing = await call('read_note', { title: 'nope' });
    assert.ok(missing.isError && /No single note/.test(missing.content[0].text));
    assert.match((await call('show_in_brain', { titles: ['From an agent'] })).content[0].text, /not open/);
  } finally { await client.close(); }
});

test('connecting an agent keeps the rest of its settings, and disconnecting removes only the brain', async () => {
  const home = await temp(), file = path.join(home, '.cursor/mcp.json');
  await fs.mkdir(path.dirname(file)); await fs.mkdir(path.join(home, '.local/bin'), { recursive: true });
  const before = { mcpServers: { other: { command: 'x', env: { A: '1' } } }, more: [1] };
  await fs.writeFile(file, JSON.stringify(before)); await fs.writeFile(path.join(home, '.local/bin/brain'), '');
  const env = { HOME: home, XDG_CONFIG_HOME: path.join(home, '.config') };
  assert.equal((await brain(env, ['connect', 'cursor'])).code, 0);
  const now = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual(now.mcpServers['digital-brain'], { command: path.join(home, '.local/bin/brain'), args: ['mcp'] });
  assert.equal((await brain(env, ['disconnect', 'cursor'])).code, 0);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), before);
  await fs.writeFile(file, '{ // mine\n}');
  assert.equal((await brain(env, ['connect', 'cursor'])).code, 1);
  assert.equal(await fs.readFile(file, 'utf8'), '{ // mine\n}');
});

test('installing never replaces someone else’s brain command', async () => {
  const home = await temp(), old = process.env.HOME; process.env.HOME = home;
  try {
    const f = path.join(home, '.local/bin/brain');
    await installCommand(script, '/some/notes'); await installCommand(script, '/some/notes');
    assert.match(await new Promise((r) => execFile(f, ['where'], { env: { PATH: process.env.PATH, HOME: home } }, (_e, out) => r(out))), /^\/some\/notes$/m);
    await fs.writeFile(f, '#!/bin/sh\necho theirs');
    await assert.rejects(installCommand(script, '/some/notes'), /already uses/);
  } finally { process.env.HOME = old; }
});
