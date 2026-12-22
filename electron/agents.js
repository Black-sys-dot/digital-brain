// Finds the AI agents on this computer and adds or removes the brain in each one's own settings.
// Only our own entry is ever touched, and a settings file is copied before its first change.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { toolEnv } from './env.js';

const KEY = 'digital-brain';
const home = (...p) => path.join(os.homedir(), ...p);
const exists = (f) => fs.access(f).then(() => true, () => false);

async function onPath(name) {
  for (const dir of toolEnv().PATH.split(path.delimiter)) if (await exists(path.join(dir, name))) return true;
  return false;
}
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { env: toolEnv(), cwd: os.homedir(), timeout: 20000 }, (err, out, errOut) => (err ? reject(new Error(String(errOut || out || err.message).trim().split('\n').at(-1))) : resolve(out))));

async function readJson(file) {
  let raw; try { raw = await fs.readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch { throw new Error(`${file} has comments or a mistake in it, so it was left alone. Add the brain there by hand`); }
}
async function writeJson(file, data) {
  const real = await fs.realpath(file).catch(() => file);
  await fs.mkdir(path.dirname(real), { recursive: true });
  const mode = await fs.stat(real).then((s) => s.mode & 0o777, () => 0o600);
  if (await exists(real) && !(await exists(`${real}.before-digital-brain`))) await fs.copyFile(real, `${real}.before-digital-brain`);
  const tmp = `${real}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode });
  await fs.rename(tmp, real);
}
/** For agents that keep their tools in a JSON file under one key. */
const jsonAgent = (file, group, entry) => ({
  connected: async () => !!(await readJson(file()).catch(() => ({})))[group]?.[KEY],
  add: async (command) => { const c = await readJson(file()); c[group] = { ...c[group], [KEY]: entry(command) }; await writeJson(file(), c); },
  remove: async () => { const c = await readJson(file()); if (!c[group]?.[KEY]) return; delete c[group][KEY]; await writeJson(file(), c); },
});
const plain = (command) => ({ command, args: ['mcp'] });

export const AGENTS = [
  { id: 'claude', name: 'Claude Code', installed: () => onPath('claude'),
    connected: async () => !!(await readJson(path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json')).catch(() => ({}))).mcpServers?.[KEY],
    add: (command) => run('claude', ['mcp', 'add', '--scope', 'user', KEY, '--', command, 'mcp']),
    remove: () => run('claude', ['mcp', 'remove', '--scope', 'user', KEY]) },
  { id: 'codex', name: 'Codex', installed: () => onPath('codex'),
    connected: async () => new RegExp(`^\\[mcp_servers\\."?${KEY}"?\\]`, 'm').test(await fs.readFile(path.join(process.env.CODEX_HOME || home('.codex'), 'config.toml'), 'utf8').catch(() => '')),
    add: (command) => run('codex', ['mcp', 'add', KEY, '--', command, 'mcp']),
    remove: () => run('codex', ['mcp', 'remove', KEY]) },
  { id: 'cursor', name: 'Cursor', installed: async () => await onPath('cursor') || onPath('cursor-agent'), ...jsonAgent(() => home('.cursor/mcp.json'), 'mcpServers', plain) },
  { id: 'antigravity', name: 'Antigravity', installed: async () => await onPath('antigravity') || onPath('agy'), ...jsonAgent(() => home('.gemini/config/mcp_config.json'), 'mcpServers', plain) },
  { id: 'opencode', name: 'OpenCode', installed: () => onPath('opencode'), ...jsonAgent(() => path.join(process.env.XDG_CONFIG_HOME || home('.config'), 'opencode/opencode.json'), 'mcp', (command) => ({ type: 'local', command: [command, 'mcp'], enabled: true })) },
];

const find = (id) => { const a = AGENTS.find((x) => x.id === id); if (!a) throw new Error('Unknown agent'); return a; };
export const listAgents = () => Promise.all(AGENTS.map(async (a) => ({ id: a.id, name: a.name, installed: await a.installed(), connected: await a.connected() })));
export async function connectAgent(id, command) {
  if (!(await exists(command))) throw new Error('The brain command is not installed yet');
  const a = find(id);
  if (!(await a.connected())) await a.add(command);
}
export async function disconnectAgent(id) { const a = find(id); if (await a.connected()) await a.remove(); }
