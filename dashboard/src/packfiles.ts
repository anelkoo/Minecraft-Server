// The user's own data, resource and shader packs (.zip). Data packs go into the world and run on the server,
// the other two are kept in uploads/ and handed to friends inside their .mrpack.
import fs from 'node:fs';
import path from 'node:path';
import * as files from './files.ts';
import { unzip } from './mrpack.ts';
import type { Extra, Server } from './store.ts';

const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });

/** What the pack is, judged by what lies at the top of the zip. */
export function detect(names: string[]): Extra[] {
  const has = (dir: string) => names.some(n => n.startsWith(`${dir}/`));
  const meta = names.includes('pack.mcmeta');
  return [meta && has('data') && 'datapack', meta && has('assets') && 'resourcepack', has('shaders') && 'shader'].filter(Boolean) as Extra[];
}

const FOLDER = { resourcepack: 'resourcepacks', shader: 'shaderpacks' };
/** Path inside the server folder. */
function where(dir: string, type: Extra, name: string) {
  if (type !== 'datapack') return `uploads/${FOLDER[type]}/${name}`;
  let level = 'world';
  try { level = /^level-name=(.+)$/m.exec(fs.readFileSync(`${dir}/server.properties`, 'utf8'))?.[1].trim() || level; } catch { /* not started yet */ }
  return `${level}/datapacks/${name}`;
}

function checkName(name: string) {
  if (!/^[^./\\\0][^/\\\0]*\.zip$/i.test(name) || name.length > 120) throw bad('Nur .zip-Dateien');
}

export function add(w: Server, dir: string, name: string, data: Buffer, wanted?: string) {
  checkName(name);
  let found: Extra[];
  try { found = detect([...unzip(data).keys()]); } catch { throw bad('Keine gültige ZIP-Datei'); }
  const type = found.find(t => !wanted || t === wanted);
  if (!type) {
    throw bad(wanted === 'datapack' ? 'Das ist kein Datenpaket (pack.mcmeta und data/ fehlen)'
      : wanted === 'resourcepack' ? 'Das ist kein Ressourcenpaket (pack.mcmeta und assets/ fehlen)'
      : wanted === 'shader' ? 'Das ist kein Shaderpaket (Ordner shaders/ fehlt)'
      : 'Kein Paket erkannt. pack.mcmeta oder shaders/ muss ganz oben in der ZIP-Datei liegen.');
  }
  const rel = where(dir, type, name);
  files.mkdirs(files.safe(dir, path.dirname(rel)));
  files.write(dir, rel, data);
  w.ownPacks = [...(w.ownPacks ?? []).filter(p => p.name !== name || p.type !== type), { name, type }];
}

export function remove(w: Server, dir: string, type: string, name: string) {
  const pack = w.ownPacks?.find(p => p.name === name && p.type === type);
  if (!pack) throw bad('Datei nicht gefunden');
  fs.rmSync(files.safe(dir, where(dir, pack.type, pack.name)), { force: true });
  w.ownPacks = w.ownPacks!.filter(p => p !== pack);
}

/** The files friends get inside their modpack. */
export const overrides = (w: Server, dir: string) => (w.ownPacks ?? []).flatMap(p => {
  if (p.type === 'datapack') return [];
  const file = `${dir}/${where(dir, p.type, p.name)}`;
  return fs.existsSync(file) ? [{ path: file, name: `overrides/${FOLDER[p.type]}/${p.name}` }] : [];
});
