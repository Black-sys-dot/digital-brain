// Installs the `brain` terminal command for this user: one script in ~/.local/share, one launcher in ~/.local/bin.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { toolEnv } from './env.js';

const MARK = '# Installed by Digital Brain';
const share = () => path.join(os.homedir(), '.local/share/digital-brain');
export const commandPath = () => path.join(os.homedir(), '.local/bin/brain');
const read = (f) => fs.readFile(f, 'utf8').catch(() => null);
const quoted = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

export async function commandInstalled() { return !!(await read(commandPath()))?.includes(MARK); }

export async function installCommand(script, dir) {
  const there = await read(commandPath());
  if (there !== null && !there.includes(MARK)) throw new Error(`Another program already uses ${commandPath()}`);
  let node;
  for (const d of toolEnv().PATH.split(path.delimiter)) { const f = path.join(d, 'node'); if (await fs.access(f).then(() => true, () => false)) { node = f; break; } }
  if (!node) throw new Error('The brain command needs Node.js, which was not found on this computer');
  const target = path.join(share(), 'brain.mjs');
  await fs.mkdir(share(), { recursive: true });
  await fs.mkdir(path.dirname(commandPath()), { recursive: true });
  // Swapped in whole, so an agent starting the command mid-update never sees half a file.
  const put = async (file, data, mode) => { await fs.writeFile(`${file}.${process.pid}.new`, data, { mode }); await fs.rename(`${file}.${process.pid}.new`, file); };
  await put(target, await fs.readFile(script), 0o644);
  await put(path.join(share(), 'config.json'), JSON.stringify({ dir }), 0o644);
  await put(commandPath(), `#!/bin/sh\n${MARK}\nif command -v node >/dev/null 2>&1; then exec node ${quoted(target)} "$@"; fi\nexec ${quoted(node)} ${quoted(target)} "$@"\n`, 0o755);
}
