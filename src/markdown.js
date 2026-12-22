// A small, safe Markdown renderer: it only ever creates text and known elements, never raw HTML.
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\(https?:[^)\s]+\)|https?:\/\/[^\s<>)]+|(?<![\w*])\*[^*\s][^*]*\*)/g;

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k === 'className' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

// Real links, not buttons, so a long title wraps with the sentence around it.
const link = (cls, title, go, text) => h('a', { href: '#', class: cls, title, onclick: (e) => { e.preventDefault(); go(); } }, text);

function inline(text, { onNote, onLink, exists }) {
  return text.split(INLINE).filter(Boolean).map((s) => {
    let m;
    if (s.startsWith('**') && s.endsWith('**') && s.length > 4) return h('strong', {}, s.slice(2, -2));
    if (s.startsWith('`') && s.endsWith('`') && s.length > 2) return h('code', {}, s.slice(1, -1));
    if ((m = s.match(/^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/))) {
      const ref = m[1].trim(), ok = exists(ref);
      return ok ? link('wiki', null, () => onNote(ref), m[2] || ref) : h('span', { class: 'wiki missing', title: 'No note has this title yet' }, m[2] || ref);
    }
    if ((m = s.match(/^\[([^\]]+)\]\((.+)\)$/))) return link('url', m[2], () => onLink(m[2]), m[1]);
    if (/^https?:/.test(s)) return link('url', null, () => onLink(s), s.replace(/^https?:\/\/(www\.)?/, ''));
    if (s.length > 2 && s.startsWith('*') && s.endsWith('*')) return h('em', {}, s.slice(1, -1));
    return s;
  });
}

export function renderMarkdown(src, ctx) {
  const out = []; let list = null, para = [], code = null;
  const flush = () => { if (para.length) out.push(h('p', {}, inline(para.join(' '), ctx))); para = []; };
  for (const line of src.split('\n')) {
    if (/^```/.test(line)) { if (code) { out.push(h('pre', {}, code.join('\n'))); code = null; } else { flush(); list = null; code = []; } continue; }
    if (code) { code.push(line); continue; }
    let m;
    if ((m = line.match(/^#{1,6}\s+(.*)/))) { flush(); list = null; out.push(h('h3', {}, inline(m[1], ctx))); }
    else if ((m = line.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)/))) {
      flush(); const tag = m[1] ? 'ol' : 'ul';
      if (list?.localName !== tag) { list = h(tag); out.push(list); }
      const box = m[2].match(/^\[( |x|X)\]\s+(.*)/);
      list.append(h('li', { class: box ? (box[1] === ' ' ? 'todo' : 'todo done') : null }, inline(box ? box[2] : m[2], ctx)));
    }
    else if ((m = line.match(/^>\s?(.*)/))) { flush(); list = null; out.push(h('blockquote', {}, inline(m[1], ctx))); }
    else if (!line.trim()) { flush(); list = null; }
    else { list = null; para.push(line.trim()); }
  }
  if (code) out.push(h('pre', {}, code.join('\n')));
  flush();
  return out;
}
