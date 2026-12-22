/** Turns one quick thought into a note: the first line is the title, and #words become tags. */
export function readThought(text) {
  const all = String(text).replace(/\r/g, '').trim(), tags = [];
  const clean = all.replace(/(^|\s)#([\p{L}][\p{L}\p{N}_-]{1,30})(?=\s|$)/gu, (_m, gap, t) => { tags.push(t); return gap; }).replace(/[ \t]+\n/g, '\n').trim();
  const [first = '', ...rest] = clean.split('\n'), line = first.replace(/^#+\s*/, '').trim();
  if (!line) return { title: tags.length ? tags.join(' ') : '', body: rest.join('\n').trim(), tags };
  if (line.length <= 70) return { title: line, body: rest.join('\n').trim(), tags };
  // A long first line is kept whole in the note, with a short title made from its start.
  const cut = line.slice(0, 60).replace(/\s+\S*$/, '').replace(/[\s,;:.–-]+$/, '') || line.slice(0, 60);
  return { title: `${cut}…`, body: clean, tags };
}
