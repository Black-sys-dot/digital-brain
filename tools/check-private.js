// Stops private things from reaching the public repository. Git runs it before every commit
// (--staged) and before every push (the whole history). It never prints what it found, only where.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const git = (...a) => execFileSync('git', a, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
const staged = process.argv.includes('--staged');
const problems = new Set();

// 1. Only files on this list may be public. Anything new has to be added here on purpose.
const ALLOWED = [/^(\.gitignore|README\.md|(index|capture)\.html|package(-lock)?\.json|vite\.config\.js|rolldown\.cli\.js)$/, /^\.githooks\/(pre-commit|pre-push)$/,
  /^electron\/[\w-]+\.(js|cjs|svg|png)$/, /^src\/(scene\/)?[\w-]+\.(js|css)$/, /^test\/[\w-]+\.test\.js$/, /^tools\/[\w-]+\.(js|py|sh|json)$/, /^public\/light\/[\w-]+\.(webp|bin)$/];
// 2. Sample notes must be exactly the ones that were written for the app.
const SAMPLES = JSON.parse(fs.readFileSync(new URL('./sample-notes.json', import.meta.url), 'utf8'));
// 3. Keys, passwords and personal paths.
const SECRETS = {
  'a private key': /-----BEGIN [A-Z ]*PRIVATE KEY/, 'an access key': /\b(AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[opusr]_\w{30,}|\bgithub_pat_\w{30,}|\bsk-(ant-|proj-)?[\w-]{24,}|\bAIza[\w-]{35}|\bya29\.[\w-]{20,}|\bxox[abprs]-[\w-]{10,}|\bak-[A-Za-z0-9]{20,}|\bas-[A-Za-z0-9]{20,}|\bhf_\w{30,}|\bnpm_\w{36}/,
  'a login token': /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\./, 'a password or key': /\b(password|passwd|secret|token|api[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["'`][^"'`\s$]{8,}["'`]/i,
  'a login inside a web address': /\b[a-z][a-z+]*:\/\/[^\s/:@"'`]+:[^\s/@"'`]+@/i, 'a personal folder': /\/(home|Users)\/(?!you\b|user\b)[A-Za-z][\w.-]*\/|C:\\Users\\/,
};
const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/gi, EMAIL_OK = /@(example\.(com|org)|users\.noreply\.github\.com|anthropic\.com)$/i;

// 4. Any line that also stands in the person's own notes.
function ownLines() {
  const dirs = new Set([path.join(os.homedir(), 'Documents/Digital Brain')]);
  if (process.env.BRAIN_DIR) dirs.add(process.env.BRAIN_DIR);
  try { dirs.add(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.local/share/digital-brain/config.json'), 'utf8')).dir); } catch { /* command not installed */ }
  const sample = new Set(), own = new Set(), lines = (t) => t.split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l.length >= 24);
  for (const f of Object.keys(SAMPLES)) try { lines(fs.readFileSync(path.join('sample-notes', f), 'utf8')).forEach((l) => sample.add(l)); } catch { /* reported below */ }
  for (const d of dirs) for (const sub of ['', '.trash']) {
    let names; try { names = fs.readdirSync(path.join(d, sub)); } catch { continue; }
    for (const f of names) if (f.endsWith('.md')) lines(fs.readFileSync(path.join(d, sub, f), 'utf8').replace(/^(created|category|sample):.*$/gm, '')).forEach((l) => { if (!sample.has(l)) own.add(l); });
  }
  return [...own];
}
const own = ownLines();

function check(file, data, where) {
  const say = (what, line) => problems.add(`${file}${line ? `:${line}` : ''} ${what}${where}`);
  if (file.startsWith('sample-notes/')) {
    if (SAMPLES[file.slice(13)] !== createHash('sha256').update(data).digest('hex')) say('is a note that is not one of the known samples');
  } else if (!ALLOWED.some((r) => r.test(file))) say('is not on the list of files that may be public');
  const binary = data.includes(0), all = data.toString(binary ? 'latin1' : 'utf8');
  if (binary) { for (const k of ['a private key', 'a personal folder']) if (SECRETS[k].test(all)) say(`contains ${k}`); return; }
  const low = all.toLowerCase();
  for (const l of own) { const at = low.indexOf(l); if (at >= 0) say('contains a line from your own notes', low.slice(0, at).split('\n').length); }
  if (file === 'package-lock.json') return; // only package names, addresses and checksums
  all.split('\n').forEach((text, i) => {
    for (const [what, r] of Object.entries(SECRETS)) if (r.test(text)) say(`contains ${what}`, i + 1);
    for (const m of text.match(EMAIL) || []) if (!EMAIL_OK.test(m)) say('contains an email address', i + 1);
  });
}

let count = 0;
if (staged) {
  for (const f of git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').toString().split('\0').filter(Boolean)) { check(f, git('show', `:${f}`), ''); count++; }
} else {
  // Every version of every file in every commit: deleting a file later does not take it out of history.
  const seen = new Set();
  for (const c of git('rev-list', '--all').toString().split('\n').filter(Boolean)) {
    for (const row of git('ls-tree', '-r', '-z', c).toString().split('\0').filter(Boolean)) {
      const [meta, f] = row.split('\t'), blob = meta.split(' ')[2], key = `${blob} ${f}`;
      if (!seen.has(key)) { seen.add(key); check(f, git('cat-file', 'blob', blob), ` (commit ${c.slice(0, 7)})`); count++; }
    }
    check('README.md', git('log', '-1', '--format=%B', c), ` (message of commit ${c.slice(0, 7)})`);
  }
}
if (problems.size) { console.error(`Stopped: private information may be about to go public.\n${[...problems].slice(0, 40).map((p) => `  ${p}`).join('\n')}`); process.exit(1); }
console.log(`Privacy check passed: ${count} files, ${own.length} lines of your own notes compared.`);
