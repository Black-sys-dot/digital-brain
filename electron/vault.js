// The vault is a plain folder of Markdown files. One note = one file, so the
// person, any text editor and any AI tool can all read and write the same brain.
import fs from 'node:fs/promises';
import path from 'node:path';

export const CATEGORIES = ['projects', 'research', 'ideas', 'conversations', 'reflections', 'knowledge'];
const KEYS = ['title', 'category', 'tags', 'source', 'link', 'created'];
/** Today where you are, not in London. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

  async function save(input, kept = {}) {
    const title = oneLine(input.title);
    if (!title) throw new Error('A note needs a title');
    let id = input.id;
    let extra = kept.extra || {};
    let created = kept.created || localDay();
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
    if (kept.set) extra = { ...extra, ...kept.set };
    if (typeof input.private === 'boolean' && (input.private || extra.private !== undefined)) extra = { ...extra, private: String(input.private) };
    const note = {
      id, title, extra, created,
      category: CATEGORIES.includes(input.category) ? input.category : 'knowledge',
      tags: (input.tags || []).map((t) => oneLine(t).replace(/[,#[\]]/g, '')).filter(Boolean),
      source: oneLine(input.source),
      link: oneLine(input.link),
      body: String(input.body || ''),
    };
    await put(id, formatNote(note));
    return note;
  }
  async function put(id, text) {
    const tmp = path.join(dir, `.${id}.${process.pid}.${++writes}.tmp`);
    await fs.writeFile(tmp, text);
    await fs.rename(tmp, fileFor(id));
  }

  /** Marks a note private (or fine to share) by touching only that line, so the rest of the file stays as it was. */
  async function setPrivate(id, on) {
    const text = (await fs.readFile(fileFor(id), 'utf8')).replace(/^\uFEFF/, ''), line = `private: ${on ? 'true' : 'false'}`;
    const m = text.match(/^---\r?\n([\s\S]*?)(\r?\n)?---(?:\r?\n|$)/);
    if (!m) return put(id, `---\n${line}\n---\n\n${text}`);
    const head = m[1].split(/\r?\n/).filter((l, i, all) => !/^private:/i.test(l) && !(/^\s*-\s/.test(l) && /^private:/i.test(all.slice(0, i).findLast((x) => !/^\s*-\s/.test(x)) || ''))).filter((l, i, all) => l || all.length > 1);
    return put(id, `---\n${[...head, line].join('\n')}\n---\n${text.slice(m[0].length)}`);
  }

  /** Adds a line to today's page, starting the page if this is the first. */
  async function today(text, now = new Date()) {
    const words = String(text || '').trim(); if (!words) throw new Error('There is nothing to add');
    const id = `daily-${localDay(now)}`, line = `- ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${words.replace(/\s*\n\s*/g, ' ')}`;
    try { await fs.writeFile(fileFor(id), formatNote({ title: `Daily ${localDay(now)}`, category: 'reflections', created: localDay(now), body: line }), { flag: 'wx' }); }
    catch (err) { if (err.code !== 'EEXIST') throw err; await fs.appendFile(fileFor(id), `${line}\n`); }
    return id;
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

  return { dir, list, setPrivate, today, save, append, remove, seed, clearSamples };
}
