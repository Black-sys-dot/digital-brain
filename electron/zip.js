// Reads the text files out of a .zip, such as a Notion export. Just enough of the format, with firm size limits.
import { inflateRawSync } from 'node:zlib';

const MAX_FILE = 4 << 20, MAX_ALL = 300 << 20;
/** Calls each(name, buffer) for every file wanted(name) accepts. Zips inside the zip are opened too. */
export function readZip(buf, wanted, each, state = { used: 0, depth: 0 }) {
  let end = buf.length - 22;
  const stop = Math.max(0, end - 65535);
  while (end >= stop && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < stop || end < 0) throw new Error('This is not a zip file, or it is damaged');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error('This zip is too large to read directly. Unzip it and choose the folder instead');
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('This zip file is damaged');
    const flags = buf.readUInt16LE(at + 8), how = buf.readUInt16LE(at + 10), packed = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const n = buf.readUInt16LE(at + 28), skip = buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32), head = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + n), inner = /\.zip$/i.test(name) && state.depth < 1;
    at += 46 + n + skip;
    if (name.endsWith('/') || (!inner && !wanted(name))) continue;
    if (flags & 1) throw new Error('This zip has a password. Unzip it and choose the folder instead');
    const limit = inner ? MAX_ALL : MAX_FILE;
    if (size > limit) continue;
    if ((state.used += size) > MAX_ALL) throw new Error('This zip holds more than 300 MB of text. Import it in parts');
    if (head + 30 > buf.length) throw new Error('This zip file is damaged');
    const from = head + 30 + buf.readUInt16LE(head + 26) + buf.readUInt16LE(head + 28), raw = buf.subarray(from, from + packed);
    if (how !== 0 && how !== 8) continue;
    const data = how ? inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }) : raw;
    if (inner) readZip(data, wanted, each, { used: state.used, depth: state.depth + 1 }); else each(name, data);
  }
}
