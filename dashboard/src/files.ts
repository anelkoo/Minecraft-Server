// The file explorer of one server folder. Every path from the browser goes through safe() or entry().
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';
import { unzip } from './mrpack.ts';

export const MAX_EDIT = 2 * 1024 * 1024;
const MAX_ZIP = 1024 ** 3;       // a ZIP is unpacked from memory
const MAX_BYTES = 0xffffffff - 1; // ZIP without zip64: 4 GB
const MAX_FILES = 65000;
const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });
const deflate = promisify(deflateRaw);

const within = (root: string, p: string) => {
  const r = path.relative(root, p);
  return r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r);
};
const lstat = (p: string) => { try { return fs.lstatSync(p); } catch { return null; } };

/** Absolute path of `rel` inside `root`. Rejects `..`, absolute paths and links that lead outside. */
export function safe(root: string, rel: string) {
  if (rel.includes('\0')) throw bad('Ungültiger Pfad');
  const p = path.resolve(root, rel);
  if (!within(path.resolve(root), p)) throw bad('Ungültiger Pfad');
  // The deepest part that already exists must really be inside, links followed.
  let at = p;
  while (!lstat(at)) at = path.dirname(at);
  let real: string;
  try { real = fs.realpathSync(at); } catch { throw bad('Ungültiger Pfad'); } // dangling link
  if (!within(fs.realpathSync(root), real)) throw bad('Ungültiger Pfad');
  return p;
}

/** Like safe(), for acting on the entry itself (rename, delete): a link is not followed, the folder is refused. */
function entry(root: string, rel: string) {
  const p = path.resolve(root, rel);
  if (rel.includes('\0') || p === path.resolve(root) || !within(path.resolve(root), p)) throw bad('Ungültiger Pfad');
  safe(root, path.relative(root, path.dirname(p)));
  if (!lstat(p)) throw bad('Datei nicht gefunden');
  return p;
}

function checkName(name: string) {
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name) || Buffer.byteLength(name) > 255) throw bad('Ungültiger Name');
  return name;
}

// The dashboard runs as root, Minecraft doesn't: what we create belongs to whoever owns the folder it is in.
function own(p: string) {
  try { const s = fs.statSync(path.dirname(p)); fs.chownSync(p, s.uid, s.gid); } catch { /* not allowed, e.g. on Windows */ }
}
export function mkdirs(dir: string) {
  if (fs.existsSync(dir)) return;
  mkdirs(path.dirname(dir));
  fs.mkdirSync(dir);
  own(dir);
}

export function list(root: string, rel: string) {
  const dir = safe(root, rel);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw bad('Ordner nicht gefunden');
  return fs.readdirSync(dir).flatMap(name => {
    let s = lstat(`${dir}/${name}`);
    if (s?.isSymbolicLink()) try { safe(root, path.join(rel, name)); s = fs.statSync(`${dir}/${name}`); } catch { /* leads outside: shown as a file */ }
    return s ? [{ name, dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, time: s.mtimeMs }] : [];
  }).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

function file(root: string, rel: string) {
  const p = safe(root, rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw bad('Datei nicht gefunden');
  return p;
}

export function readText(root: string, rel: string) {
  const p = file(root, rel);
  if (fs.statSync(p).size > MAX_EDIT) throw bad('Zu groß für den Editor (höchstens 2 MB). Lade die Datei herunter.');
  const data = fs.readFileSync(p);
  if (data.includes(0)) throw bad('Das ist keine Textdatei');
  return data.toString('utf8');
}

/** Creates or replaces a file; its folder must exist. */
export function write(root: string, rel: string, data: Buffer) {
  const p = safe(root, rel);
  checkName(path.basename(p));
  if (!fs.existsSync(path.dirname(p))) throw bad('Ordner nicht gefunden');
  const isNew = !fs.existsSync(p);
  if (!isNew && !fs.statSync(p).isFile()) throw bad('Dort gibt es schon einen Ordner mit diesem Namen');
  fs.writeFileSync(p, data);
  if (isNew) own(p);
}

export function create(root: string, rel: string, name: string, dir: boolean) {
  const p = safe(root, path.join(rel, checkName(name)));
  if (lstat(p)) throw bad('Den Namen gibt es schon');
  if (dir) fs.mkdirSync(p); else fs.writeFileSync(p, '', { flag: 'wx' });
  own(p);
}

export function rename(root: string, rel: string, name: string) {
  const from = entry(root, rel);
  const to = path.join(path.dirname(from), checkName(name));
  if (lstat(to)) throw bad('Den Namen gibt es schon');
  fs.renameSync(from, to);
}

export function remove(root: string, rels: string[]) {
  for (const p of rels.map(r => entry(root, r))) fs.rmSync(p, { recursive: true, force: true });
}

/** What to download: a single file as it is, anything else as a ZIP. */
export function single(root: string, rels: string[]) {
  if (rels.length !== 1) return null;
  const p = safe(root, rels[0]);
  return fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
}

/**
 * ZIP of the given files and folders, produced piece by piece (one file in memory at a time).
 * Links are left out. Size limits are checked right away, before anything is sent.
 */
export function zip(root: string, rels: string[]) {
  const files: { path: string; name: string; dir: boolean }[] = [];
  let total = 0;
  const add = (p: string, name: string) => {
    const s = lstat(p);
    if (!s || (!s.isFile() && !s.isDirectory())) return;
    total += s.size;
    if (total > MAX_BYTES || files.length >= MAX_FILES) throw bad('Zu groß für eine ZIP-Datei (höchstens 4 GB). Wähle weniger aus.');
    files.push({ path: p, name: s.isDirectory() ? `${name}/` : name, dir: s.isDirectory() });
    if (s.isDirectory()) for (const f of fs.readdirSync(p)) add(`${p}/${f}`, `${name}/${f}`);
  };
  for (const rel of rels) {
    const p = safe(root, rel);
    if (!lstat(p)) throw bad('Datei nicht gefunden');
    if (p === path.resolve(root)) for (const f of fs.readdirSync(p)) add(`${p}/${f}`, f);
    else add(p, path.basename(p));
  }
  return zipChunks(files);
}

export async function* zipChunks(files: { name: string; path?: string; data?: Buffer; dir?: boolean }[]) {
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const data = f.data ?? (f.dir ? Buffer.alloc(0) : await fs.promises.readFile(f.path!));
    const small = data.length ? await deflate(data) : data;
    const method = small.length < data.length ? 8 : 0;
    const body = method ? small : data;
    const name = Buffer.from(f.name);
    // The fields local header and central directory share: version, UTF-8 flag, method, date, crc, sizes.
    const meta = Buffer.alloc(26);
    meta.writeUInt16LE(20, 0); meta.writeUInt16LE(0x0800, 2); meta.writeUInt16LE(method, 4);
    meta.writeUInt16LE(0x21, 8); meta.writeUInt32LE(crc32(data), 10);
    meta.writeUInt32LE(body.length, 14); meta.writeUInt32LE(data.length, 18); meta.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(4); local.writeUInt32LE(0x04034b50);
    const head = Buffer.alloc(6); head.writeUInt32LE(0x02014b50); head.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([head, meta, tail, name]));
    yield Buffer.concat([local, meta, name]);
    yield body;
    offset += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  yield Buffer.concat([dir, end]);
}

/** Unpacks a ZIP into the folder it is in; existing files are replaced. Nothing is written if any entry is unsafe. */
export function extract(root: string, rel: string) {
  const src = file(root, rel);
  if (fs.statSync(src).size > MAX_ZIP) throw bad('ZIP-Datei zu groß zum Entpacken (höchstens 1 GB)');
  const dest = path.dirname(src);
  let entries: ReturnType<typeof unzip>;
  try { entries = unzip(fs.readFileSync(src)); } catch { throw bad('Keine gültige ZIP-Datei'); }
  if (entries.size > MAX_FILES) throw bad('Zu viele Dateien in der ZIP-Datei');
  const out = [...entries].map(([name, read]) => {
    const clean = name.replace(/\\/g, '/');
    if (clean.startsWith('/') || clean.split('/').includes('..')) throw bad('Die ZIP-Datei enthält ungültige Pfade');
    const target = safe(root, path.relative(root, path.join(dest, clean)));
    return { target, read, dir: clean.endsWith('/') };
  });
  let left = 4 * MAX_ZIP;
  for (const e of out) {
    if (e.dir) { mkdirs(e.target); continue; }
    let data: Buffer;
    try { data = e.read(left); } catch { throw bad('Die ZIP-Datei ist beschädigt oder zu groß zum Entpacken'); }
    left -= data.length;
    mkdirs(path.dirname(e.target));
    // A link already lying there must not take the write outside.
    write(root, path.relative(root, e.target), data);
  }
}
