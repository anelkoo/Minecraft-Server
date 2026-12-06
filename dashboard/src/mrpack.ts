// Builds a client .mrpack (Modrinth modpack) with the mods friends need for a world.
// Format: https://support.modrinth.com/en/articles/8802351-modrinth-modpack-format-mrpack
import { crc32 } from 'node:zlib';
import type { World } from './store.ts';

type GetJson = (url: string) => Promise<any>;
const API = 'https://api.modrinth.com/v2';

/** Newest release for the world's version, like itzg picks it for the server. */
async function resolve(idOrSlug: string, mc: string, get: GetJson, loader = 'fabric') {
  const q = `loaders=${encodeURIComponent(JSON.stringify([loader]))}&game_versions=${encodeURIComponent(JSON.stringify([mc]))}`;
  const versions: any[] = await get(`${API}/project/${encodeURIComponent(idOrSlug)}/version?${q}`);
  const v = versions.find(x => x.version_type === 'release') ?? versions[0];
  if (!v) throw new Error(`Keine Fabric-Version von „${idOrSlug}“ für Minecraft ${mc}`);
  return v;
}

export async function buildIndex(w: World, get: GetJson, modsOnly = false) {
  // Required mods for friends, then optional client-only mods; dependencies follow their parent's env.
  const extras = modsOnly ? [] : (w.extras ?? []).filter(e => e.type !== 'datapack'); // datapacks only run on the server
  const queue = [
    ...w.mods.filter(m => m.clientToo).map(m => ({ id: m.slug, env: 'required', dir: 'mods', loader: 'fabric' })),
    ...w.clientMods.map(m => ({ id: m.slug, env: 'optional', dir: 'mods', loader: 'fabric' })),
    // Shaders need Iris (which pulls in Sodium as its dependency).
    ...(extras.some(e => e.type === 'shader') ? [{ id: 'iris', env: 'optional', dir: 'mods', loader: 'fabric' }] : []),
    ...extras.map(e => e.type === 'shader'
      ? { id: e.slug, env: 'optional', dir: 'shaderpacks', loader: 'iris' }
      : { id: e.slug, env: 'optional', dir: 'resourcepacks', loader: 'minecraft' }),
  ];
  if (!queue.length) throw new Error('Diese Welt braucht keine Mods bei Freunden');
  const seen = new Set<string>();
  const files = [];
  while (queue.length) {
    const { id, env, dir, loader } = queue.shift()!;
    const v = await resolve(id, w.version, get, loader);
    if (seen.has(v.project_id)) continue;
    seen.add(v.project_id);
    const f = v.files.find((x: any) => x.primary) ?? v.files[0];
    files.push({
      path: `${dir}/${f.filename}`, hashes: { sha1: f.hashes.sha1, sha512: f.hashes.sha512 },
      env: { client: env, server: 'unsupported' }, downloads: [f.url], fileSize: f.size,
    });
    for (const d of v.dependencies ?? []) if (d.dependency_type === 'required' && d.project_id) queue.push({ id: d.project_id, env, dir: 'mods', loader: 'fabric' });
  }
  const loaders: any[] = await get('https://meta.fabricmc.net/v2/versions/loader');
  return {
    formatVersion: 1, game: 'minecraft', versionId: new Date().toISOString().slice(0, 10), name: w.name,
    summary: `Mods für die Welt „${w.name}“`, files,
    dependencies: { minecraft: w.version, 'fabric-loader': (loaders.find(l => l.stable) ?? loaders[0]).version },
  };
}

/** Minimal zip (stored, no compression) with a single file, enough for modrinth.index.json. */
export function zipOne(name: string, data: Buffer) {
  const n = Buffer.from(name);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}
