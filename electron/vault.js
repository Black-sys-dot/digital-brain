// The vault is a plain folder of Markdown files. One note = one file, so the
// person, any text editor and any AI tool can all read and write the same brain.
import fs from 'node:fs/promises';
import path from 'node:path';

export const CATEGORIES = ['projects', 'research', 'ideas', 'conversations', 'reflections', 'knowledge'];
const KEYS = ['title', 'category', 'tags', 'source', 'link', 'created'];
const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

function unquote(raw) {
  const v = raw.trim();
  if (v.startsWith('"') && v.endsWith('"') && v.length > 1) {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  if (v.startsWith("'") && v.endsWith("'") && v.length > 1) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}
const quote = (v) => (/^[\w][\w \-./?=&%+,()]*$/.test(v) ? v : JSON.stringify(v));

export function parseNote(id, text) {
  const meta = {};
  let body = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = body.match(/^---\n([\s\S]*?)\n?---(?:\n|$)/);
  if (m) {
    body = body.slice(m[0].length);
    let last = null;
    for (const line of m[1].split('\n')) {
      const item = line.match(/^\s*-\s+(.*)$/);
      if (item && last) {
        meta[last] = [].concat(meta[last] || [], unquote(item[1]));
        continue;
      }
      const kv = line.match(/^([\w-]+):\s*(.*)$/);
      if (kv) { last = kv[1].toLowerCase(); meta[last] = unquote(kv[2]); }
    }
  }
  const rawTags = Array.isArray(meta.tags) ? meta.tags : String(meta.tags || '').replace(/^\[|\]$/g, '').split(',');
  const category = String(meta.category || '').toLowerCase();
  const { title, category: _c, tags: _t, source, link, created, ...extra } = meta;
  return {
    id,
    title: oneLine(title) || id.replace(/-/g, ' '),
    category: CATEGORIES.includes(category) ? category : 'knowledge',
    tags: [...new Set(rawTags.map((t) => unquote(t).replace(/^#/, '').trim()).filter(Boolean))],
    source: oneLine(source),
    link: oneLine(link),
    created: oneLine(created),
    extra,
    body: body.trim(),
  };
}

export function formatNote(n) {
  const out = ['---'];
  for (const k of KEYS) {
    const v = k === 'tags' ? (n.tags || []).join(', ') : oneLine(n[k]);
    if (v) out.push(`${k}: ${quote(v)}`);
  }
  // Fields other tools added are kept as they were.
  for (const [k, v] of Object.entries(n.extra || {})) {
    if (Array.isArray(v)) out.push(`${k}:`, ...v.map((x) => `  - ${quote(String(x))}`));
    else out.push(`${k}: ${quote(String(v))}`);
  }
  out.push('---', '', (n.body || '').trim(), '');
  return out.join('\n');
}

export const slugify = (s) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'note';

export function createVault(dir, trash = (f) => fs.rm(f)) {
  const fileFor = (id) => {
    if (typeof id !== 'string' || !id || id.startsWith('.') || /[\\/\0]/.test(id)) throw new Error('Invalid note id');
    return path.join(dir, `${id}.md`);
  };
  let writes = 0;
  const exists = (f) => fs.access(f).then(() => true, () => false);

  async function list() {
    const names = (await fs.readdir(dir)).filter((f) => f.endsWith('.md') && !f.startsWith('.')).sort();
    const notes = await Promise.all(names.map(async (f) => {
      try { return parseNote(f.slice(0, -3), await fs.readFile(path.join(dir, f), 'utf8')); }
      catch { return null; } // removed or unreadable between readdir and read
    }));
    return notes.filter(Boolean);
  }

  async function save(input) {
    const title = oneLine(input.title);
    if (!title) throw new Error('A note needs a title');
    let id = input.id;
    let extra = {};
    let created = new Date().toISOString().slice(0, 10);
    if (id) {
      const file = fileFor(id);
      if (await exists(file)) {
        const old = parseNote(id, await fs.readFile(file, 'utf8'));
        extra = old.extra;
        created = old.created || created;
      }
    } else {
      // Claiming the name with 'wx' keeps two programs adding the same title from overwriting each other.
      const base = slugify(title);
      for (let i = 1; ; i++) {
        id = i > 1 ? `${base}-${i}` : base;
        try { await fs.writeFile(fileFor(id), '', { flag: 'wx' }); break; } catch (err) { if (err.code !== 'EEXIST') throw err; }
      }
    }
    const note = {
      id, title, extra, created,
      category: CATEGORIES.includes(input.category) ? input.category : 'knowledge',
      tags: (input.tags || []).map((t) => oneLine(t).replace(/[,#[\]]/g, '')).filter(Boolean),
      source: oneLine(input.source),
      link: oneLine(input.link),
      body: String(input.body || ''),
    };
    const tmp = path.join(dir, `.${id}.${process.pid}.${++writes}.tmp`);
    await fs.writeFile(tmp, formatNote(note));
    await fs.rename(tmp, fileFor(id));
    return note;
  }

  // Adds to the end of the file itself, so nothing already in the note can be lost.
  async function append(id, text) {
    const file = fileFor(id);
    if (!(await exists(file))) throw new Error('That note no longer exists');
    await fs.appendFile(file, `\n${String(text).trim()}\n`);
  }

  async function remove(id) {
    const file = fileFor(id);
    try { await trash(file); } catch (err) {
      if (!(await exists(file))) throw err;
      // No system trash here (some drives have none): keep the note in a hidden folder instead.
      await fs.mkdir(path.join(dir, '.trash'), { recursive: true });
      await fs.rename(file, path.join(dir, '.trash', `${id}-${Date.now()}.md`));
    }
  }

  async function seed(from) {
    await fs.mkdir(dir, { recursive: true });
    if ((await fs.readdir(dir)).length) return false;
    for (const f of await fs.readdir(from)) {
      if (f.endsWith('.md')) await fs.writeFile(path.join(dir, f), await fs.readFile(path.join(from, f)));
    }
    return true;
  }

  async function clearSamples() {
    const samples = (await list()).filter((n) => n.extra.sample === 'true');
    for (const n of samples) await remove(n.id);
    return samples.length;
  }

  return { dir, list, save, append, remove, seed, clearSamples };
}
