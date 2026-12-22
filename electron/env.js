import os from 'node:os';
import path from 'node:path';

/** Apps started from a menu often miss the folders a terminal has. */
export function toolEnv() {
  const home = os.homedir();
  const extra = [path.join(home, '.local/bin'), path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
  const env = { ...process.env };
  env.PATH = [...new Set([...(env.PATH || '').split(path.delimiter), ...extra])].filter(Boolean).join(path.delimiter);
  return env;
}
