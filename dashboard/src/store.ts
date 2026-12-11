import fs from 'node:fs';
import type { LoaderId, Parked } from './loaders.ts';

export const DATA = process.env.DATA_DIR || '/data';
const FILE = `${DATA}/servers.json`;

// Servers used to be called worlds: move the old file and folder over once. Folder first, so a crash in between is redone.
export function migrate() {
  if (fs.existsSync(FILE) || !fs.existsSync(`${DATA}/worlds.json`)) return;
  if (fs.existsSync(`${DATA}/worlds`)) fs.renameSync(`${DATA}/worlds`, `${DATA}/servers`);
  const { worlds, ...rest } = JSON.parse(fs.readFileSync(`${DATA}/worlds.json`, 'utf8'));
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify({ ...rest, servers: worlds ?? [] }, null, 2));
  fs.renameSync(`${FILE}.tmp`, FILE);
  fs.renameSync(`${DATA}/worlds.json`, `${DATA}/worlds.json.bak`); // kept for going back to an older version
}
migrate();

export type Settings = {
  difficulty: string; mode: string; seed: string; motd: string;
  maxPlayers: number; pvp: boolean; whitelist: boolean; onlineMode: boolean;
  properties?: string; // extra server.properties lines (key=value), passed to itzg as CUSTOM_SERVER_PROPERTIES
};
export type Extra = 'shader' | 'resourcepack' | 'datapack';
export type Server = {
  id: string; name: string; version: string; memory: string; port: number;
  loader?: LoaderId;                               // server software, missing = fabric
  stash?: Partial<Record<LoaderId, Parked>>;       // what was set up for another software, back when switching to it
  settings: Settings;
  mods: { slug: string; title: string; clientToo?: boolean }[]; // server mods from Modrinth
  clientMods: { slug: string; title: string }[];  // client-only, shown to friends
  extras?: { slug: string; title: string; type: Extra }[]; // shaders/resource packs for friends, datapacks for the server
  jars: string[];                                  // uploaded .jar files
  ownPacks?: { name: string; type: Extra }[];      // uploaded data, resource and shader packs (packfiles.ts)
  packs?: { name: string; mc: string; count: number; date: number; slug?: string; slugs?: string[]; jars?: string[]; uses?: string[]; usesJars?: string[] }[]; // unpacked modpacks: slugs/jars = what this pack added, uses/usesJars = everything in it
  modpack?: string;                                // Modrinth slug or /data/modpack.mrpack
  tunnelId?: string; address?: string; lastBackup?: number;
  backupKeep?: number;                             // how many backups stay, missing = 10, 0 = all
};

export const state: { servers: Server[] } = fs.existsSync(FILE)
  ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
  : { servers: [] };

export function save() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(state, null, 2));
  fs.renameSync(`${FILE}.tmp`, FILE);
}

export const serverDir = (id: string) => `${DATA}/servers/${id}`;

export function getServer(id: string): Server {
  const w = state.servers.find(w => w.id === id);
  if (!w) throw Object.assign(new Error('Server nicht gefunden'), { status: 404 });
  return w;
}

export function freePort(): number {
  const used = new Set(state.servers.map(w => w.port));
  let p = 25565;
  while (used.has(p)) p++;
  if (p > 25800) throw new Error('Zu viele Server'); // keeps the fixed IP (port - 25555) valid
  return p;
}
