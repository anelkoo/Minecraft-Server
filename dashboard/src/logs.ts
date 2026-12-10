// Minecraft's own log files in <server>/logs: latest.log plus one .log.gz per older day/start.
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';

const NAME_RE = /^(latest\.log|\d{4}-\d{2}-\d{2}-\d+\.log\.gz)$/;
const MAX = 5 * 1024 * 1024; // the UI filters in the browser, so latest.log is cut to its last 5 MB

export function checkName(file: string) {
  if (!NAME_RE.test(file)) throw Object.assign(new Error('Ungültiger Dateiname'), { status: 400 });
  return file;
}

/** latest.log first, then the older ones newest first. */
export function list(dir: string) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => NAME_RE.test(f))
    .map(file => { const st = fs.statSync(`${dir}/${file}`); return { file, size: st.size, time: st.mtimeMs }; })
    .sort((a, b) => (a.file === 'latest.log' ? -1 : b.file === 'latest.log' ? 1 : b.time - a.time));
}

/**
 * Text of a log. For latest.log, `from` = byte offset already shown: only what came after is returned,
 * or everything again if the file started over (new server start). `size` is the next `from`;
 * the returned `from` differs from the asked one when the text replaces what was shown.
 */
export function read(dir: string, file: string, from = 0) {
  const p = `${dir}/${checkName(file)}`;
  if (!fs.existsSync(p)) return { text: '', from: 0, size: 0, cut: false };
  if (file.endsWith('.gz')) return { text: gunzipSync(fs.readFileSync(p)).toString('utf8'), from: 0, size: 0, cut: false };
  const size = fs.statSync(p).size;
  if (from > size) from = 0;
  const start = Math.max(from, size - MAX);
  const buf = Buffer.alloc(size - start);
  const fd = fs.openSync(p, 'r');
  try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
  return { text: buf.toString('utf8'), from: start, size, cut: start > from };
}
