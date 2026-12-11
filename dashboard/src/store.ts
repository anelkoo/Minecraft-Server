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
  ip: number;                                      // last part of its fixed address 10.77.1.x, never changes (playit tunnels point there)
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

// The address used to follow from the port; servers from then keep exactly that one.
if (state.servers.some(w => w.ip === undefined)) {
  for (const w of state.servers) w.ip ??= w.port - 25555;
  save();
}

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

export function freeIp(): number {
  const used = new Set(state.servers.map(w => w.ip));
  let n = 10;
  while (used.has(n)) n++;
  if (n > 254) throw new Error('Zu viele Server');
  return n;
}

/** Where automatic ports come from, e.g. PORT_RANGE=25565-25800. */
export function portRange(raw = process.env.PORT_RANGE): [number, number] {
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(raw ?? '');
  const [a, b] = m ? [+m[1], +m[2]] : [25565, 25800];
  return a >= 1024 && b <= 65535 && a <= b ? [a, b] : [25565, 25800];
}

export function freePort(): number {
  const used = new Set(state.servers.map(w => w.port));
  const [first, last] = portRange();
  let p = first;
  while (used.has(p)) p++;
  if (p > last) throw Object.assign(new Error('Kein freier Port mehr in der Port-Range'), { status: 400 });
  return p;
}

/** A port typed by the user for server `id`. */
export function checkPort(value: unknown, id: string): number {
  const bad = (m: string) => Object.assign(new Error(m), { status: 400 });
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw bad('Der Port muss zwischen 1024 und 65535 liegen');
  if (port === 8080) throw bad('Port 8080 gehört dem Dashboard');
  const other = state.servers.find(w => w.id !== id && w.port === port);
  if (other) throw bad(`Port ${port} nutzt schon der Server „${other.name}“`);
  return port;
}
