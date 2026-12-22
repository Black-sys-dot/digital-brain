// Turns a folder of Markdown or text files, or a Notion export, into notes. Nothing is saved until you choose.
import fs from 'node:fs/promises';
import path from 'node:path';
import { secretInNote } from '../src/private.js';
import { CATEGORIES, localDay, parseNote } from './vault.js';
import { readZip } from './zip.js';

const MAX_NOTES = 5000, MAX_FILE = 1 << 20;
const TEXT = /\.(md|markdown|txt)$/i, HEX = /[ -]([0-9a-f]{32})$/i;
const GUESS = [['projects', /\b(projects?|work|tasks?|roadmap|sprint)\b/i], ['research', /\b(research|papers?|reading|articles?|books?|sources?|literature)\b/i], ['ideas', /\b(ideas?|brainstorm\w*|someday|inbox)\b/i],
  ['conversations', /\b(meetings?|calls?|conversations?|interviews?|people|1-1|chats?)\b/i], ['reflections', /\b(journals?|diary|diaries|daily|reflections?|personal|thoughts?|morning pages)\b/i]];
const day = (v) => { const m = String(v || '').match(/^\d{4}-\d{2}-\d{2}/); if (m) return m[0]; const d = v ? new Date(v) : null; return d && !Number.isNaN(+d) ? localDay(d) : ''; };
const parts = (name) => name.replace(/\\/g, '/').split('/').filter(Boolean);
const bare = (file) => file.replace(/\.[a-z]+$/i, '').replace(HEX, '').trim();
const plain = (p) => { try { return decodeURIComponent(p); } catch { return p; } };

/** files: [{ name: 'folder/Page abc….md', text, time }] */
export function toNotes(files, from) {
  const notion = files.filter((f) => HEX.test(f.name.replace(/\.[a-z]+$/i, ''))).length > files.length / 2;
  const items = files.map((f) => {
    const where = parts(f.name), file = where.pop(), n = parseNote(bare(file), f.text);
    let { body } = n; const h1 = body.match(/^#\s+(.+)\n?/), given = n.title !== n.id.replace(/-/g, ' ');
    // Notion cuts long names off in the file name, but keeps them whole in the heading. Elsewhere links use the file name.
    const title = (given ? n.title : notion && h1 ? h1[1] : bare(file)).trim().slice(0, 160) || 'Untitled';
    if (h1 && (notion || h1[1].trim() === title)) body = body.slice(h1[0].length).trim();
    let { tags, created } = n; const props = {};
    if (notion) { // properties of a database page sit under the heading as "Name: value"
      const lines = body.split('\n'); let i = 0;
      while (i < lines.length && /^[A-Z][\w /-]{0,30}: \S/.test(lines[i]) && !/^https?:/i.test(lines[i])) { const at = lines[i].indexOf(': '); props[lines[i].slice(0, at).toLowerCase()] = lines[i].slice(at + 2).trim(); i++; }
      if (i && (i === lines.length || !lines[i].trim())) {
        const used = new Set(['tags', 'tag', 'created', 'created time', 'date created']);
        tags = [...tags, ...(props.tags || props.tag || '').split(',').map((t) => t.trim()).filter(Boolean)]; created ||= props.created || props['created time'] || props['date created'] || '';
        body = [...lines.slice(0, i).filter((l) => !used.has(l.slice(0, l.indexOf(':')).toLowerCase())), ...lines.slice(i)].join('\n').trim();
      }
    }
    for (const [, t] of body.replace(/```[\s\S]*?```/g, '').matchAll(/(?:^|\s)#([\p{L}][\p{L}\p{N}/_-]{1,30})(?=\s|$)/gu)) if (!/^[0-9a-f]{6}$/i.test(t)) tags.push(t);
    tags = [...new Set(tags.map((t) => t.replace(/[,#[\]]/g, '').trim()).filter(Boolean))].slice(0, 8);
    const said = String(f.text.match(/^category:\s*["']?(\w+)/m)?.[1] || '').toLowerCase(), places = where.map((p) => p.replace(HEX, '').replace(/[_-]+/g, ' '));
    const category = CATEGORIES.includes(said) ? said : [...places.reverse(), tags.join(' '), title].map((s) => GUESS.find(([, r]) => r.test(s))?.[0]).find(Boolean) || 'knowledge';
    const extra = { ...n.extra }; for (const k of ['date', 'updated', 'modified', 'sample']) delete extra[k];
    return { file: f.name, title, body, tags, category, created: day(created || n.extra.date) || day(f.time) || localDay(), source: n.source || from, link: n.link, extra };
  });
  const byId = new Map(), byFile = new Map();
  items.forEach((n) => { const f = parts(n.file).pop(), id = f.replace(/\.[a-z]+$/i, '').match(HEX)?.[1]; if (id) byId.set(id.toLowerCase(), n.title); byFile.set(bare(f).toLowerCase(), n.title); });
  for (const n of items) {
    n.body = n.body.replace(/\r/g, '')
      .replace(/!\[\[([^\]]+)\]\]/g, (_, f) => `(attachment: ${f.split('|')[0]})`)
      .replace(/!\[([^\]]*)\]\((?!https?:)([^)]+)\)/g, (_, alt, f) => `(image: ${alt || plain(parts(f).pop() || 'picture')})`)
      .replace(/!\[([^\]]*)\]\((https?:[^)]+)\)/g, (_, alt, url) => `[${alt || 'image'}](${url})`)
      .replace(/\[([^\]]+)\]\((?!https?:|mailto:|#)([^)\s]+\.(?:md|markdown))(?:#[^)]*)?\)/gi, (_, label, f) => { const g = plain(parts(f).pop()).replace(/\.[a-z]+$/i, ''), to = byId.get(g.match(HEX)?.[1]?.toLowerCase()) || byFile.get(bare(`${g}.md`).toLowerCase()); return to ? `[[${to}]]` : label; })
      .replace(/\[([^\]]+)\]\(https?:\/\/(?:www\.)?notion\.(?:so|site)\/[^)]*?([0-9a-f]{32})[^)]*\)/gi, (all, _l, id) => (byId.has(id.toLowerCase()) ? `[[${byId.get(id.toLowerCase())}]]` : all))
      .replace(/\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/g, (_, ref, _h, label) => { const f = parts(ref).pop() || ref; return `[[${byFile.get(f.toLowerCase()) || f}${label || ''}]]`; });
  }
  return items.filter((n) => n.body.trim() || n.tags.length);
}

async function walk(dir, avoid) {
  const files = []; let skipped = 0;
  const into = async (d) => {
    if (path.resolve(d) === avoid) return;
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue; // app folders such as .obsidian
      const f = path.join(d, e.name);
      if (e.isDirectory()) await into(f);
      else if (e.isFile() && TEXT.test(e.name)) {
        const s = await fs.stat(f);
        if (s.size > MAX_FILE || files.length >= MAX_NOTES) { skipped++; continue; }
        files.push({ name: path.relative(dir, f), text: await fs.readFile(f, 'utf8'), time: s.mtime });
      }
    }
  };
  await into(dir);
  return { files, skipped };
}

export function createImporter(vault) {
  let ready = [];
  /** Reads a folder or .zip and says what is in it. */
  async function look(from) {
    const own = path.resolve(vault.dir), at = path.resolve(from);
    if (at === own || at.startsWith(own + path.sep)) throw new Error('That is where your brain already keeps its notes');
    let files = [], skipped = 0; const zip = /\.zip$/i.test(from);
    if (zip) readZip(await fs.readFile(from), (n) => TEXT.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n), (name, data) => { if (files.length >= MAX_NOTES || data.length > MAX_FILE) skipped++; else files.push({ name, text: data.toString('utf8') }); });
    else if ((await fs.stat(from)).isDirectory()) ({ files, skipped } = await walk(from, own));
    else files = [{ name: path.basename(from), text: await fs.readFile(from, 'utf8'), time: (await fs.stat(from)).mtime }];
    const label = files.some((f) => HEX.test(f.name.replace(/\.[a-z]+$/i, ''))) ? 'Notion' : path.basename(from).replace(/\.zip$/i, '');
    const have = new Set((await vault.list()).map((n) => `${n.title.toLowerCase()}\n${n.body.trim()}`));
    ready = toNotes(files, label);
    return { from: label, skipped, notes: ready.map((n, i) => ({ i, title: n.title, category: n.category, folder: parts(n.file).slice(0, -1).map((p) => p.replace(HEX, '')).join(' / '), size: n.body.length, risk: secretInNote(n), already: have.has(`${n.title.toLowerCase()}\n${n.body.trim()}`) })) };
  }
  /** Saves the chosen ones. Anything that looks like it holds a secret comes in as private. */
  async function run(picks, category) {
    const chosen = [...new Set(picks)].map((i) => ready[i]).filter(Boolean); let hidden = 0;
    for (const n of chosen) {
      const extra = { ...n.extra }; if (extra.private === undefined && secretInNote(n)) { extra.private = 'true'; hidden++; }
      await vault.save({ ...n, category: CATEGORIES.includes(category) ? category : n.category }, { created: n.created, extra });
    }
    ready = [];
    return { added: chosen.length, hidden };
  }
  return { look, run };
}
