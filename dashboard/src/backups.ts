import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { save, state, serverDir, type Server } from './store.ts';
import { rcon } from './docker.ts';

const run = promisify(execFile);
export const BACKUPS = process.env.BACKUP_DIR || '/backups';
export const KEEP = 10;
const FILE_RE = /^[\w-]+\.tar\.gz$/;

const dir = (id: string) => `${BACKUPS}/${id}`;

export function list(id: string) {
  if (!fs.existsSync(dir(id))) return [];
  return fs.readdirSync(dir(id)).filter(f => FILE_RE.test(f))
    .map(file => { const st = fs.statSync(`${dir(id)}/${file}`); return { file, size: st.size, time: st.mtimeMs }; })
    .sort((a, b) => b.time - a.time);
}

/** Backup folders of deleted servers (delete keeps backups), newest backup first. */
export function orphans() {
  if (!fs.existsSync(BACKUPS)) return [];
  const ids = new Set(state.servers.map(w => w.id));
  return fs.readdirSync(BACKUPS).filter(id => /^[0-9a-f]{6}$/.test(id) && !ids.has(id))
    .map(id => ({ id, backups: list(id) })).filter(o => o.backups.length)
    .map(o => ({ id: o.id, count: o.backups.length, time: o.backups[0].time }))
    .sort((a, b) => b.time - a.time);
}

export function checkFile(file: string) {
  if (!FILE_RE.test(file)) throw Object.assign(new Error('Ungültiger Dateiname'), { status: 400 });
  return file;
}

/** Oldest files beyond `keep`, given newest-first names. 0 keeps everything. */
export const toDelete = (newestFirst: string[], keep = KEEP) => (keep ? newestFirst.slice(keep) : []);

export function prune(w: Server) {
  for (const old of toDelete(list(w.id).map(b => b.file), w.backupKeep ?? KEEP)) fs.rmSync(`${dir(w.id)}/${old}`);
}

/** `rotate` off: for the safety copy before a restore, which must not delete the backup being restored. */
export async function backup(w: Server, running: boolean, rotate = true) {
  fs.mkdirSync(dir(w.id), { recursive: true });
  const file = `${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`;
  if (running) { await rcon(w.id, 'save-off'); await rcon(w.id, 'save-all flush'); }
  try {
    // Server jars and libraries are re-downloaded on start, so leave them out (~140 MB less).
    // Same for the caches of the other server programs and the jars parked by a software switch (mods.paper/ etc.).
    const skip = ['./libraries', './versions', './.fabric', './.cache', './cache', './bundler', './mods.*', './plugins.*'].map(p => `--exclude=${p}`);
    await run('tar', ['-czf', `${dir(w.id)}/${file}`, ...skip, '-C', serverDir(w.id), '.']);
  } finally {
    if (running) await rcon(w.id, 'save-on');
  }
  if (rotate) prune(w);
  w.lastBackup = Date.now();
  save();
  return file;
}

/** Server must be stopped. Replaces the server folder with the backup. */
export async function restore(w: Server, file: string) {
  const src = `${dir(w.id)}/${checkFile(file)}`;
  if (!fs.existsSync(src)) throw Object.assign(new Error('Backup nicht gefunden'), { status: 404 });
  fs.rmSync(serverDir(w.id), { recursive: true, force: true });
  fs.mkdirSync(serverDir(w.id), { recursive: true });
  await run('tar', ['-xzf', src, '-C', serverDir(w.id)]);
}

/** Every backup of a server, folder and all. */
export function removeAll(id: string) {
  fs.rmSync(dir(id), { recursive: true, force: true });
}

export function remove(w: Server, file: string) {
  fs.rmSync(`${dir(w.id)}/${checkFile(file)}`, { force: true });
}
