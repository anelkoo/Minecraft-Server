// Builds a client .mrpack (Modrinth modpack) with the mods friends need for a server.
// Format: https://support.modrinth.com/en/articles/8802351-modrinth-modpack-format-mrpack
import { crc32, inflateRawSync } from 'node:zlib';
import type { Server } from './store.ts';
import { clientLoader, clientLoaderVersion, loaderOf } from './loaders.ts';

type GetJson = (url: string, body?: unknown) => Promise<any>;
const API = 'https://api.modrinth.com/v2';

/** Newest release for the server's version, like itzg picks it for the server; null if there is none. */
async function latest(idOrSlug: string, mc: string, get: GetJson, loader: string | string[] = 'fabric') {
  const q = `loaders=${encodeURIComponent(JSON.stringify([loader].flat()))}&game_versions=${encodeURIComponent(JSON.stringify([mc]))}`;
  const versions: any[] = await get(`${API}/project/${encodeURIComponent(idOrSlug)}/version?${q}`);
  return versions.find(x => x.version_type === 'release') ?? versions[0] ?? null;
}

// Files made for Fabric and NeoForge at once list the dependencies of both, e.g. Zoomify needs
// KotlinLangForge (1vrSzlao) only on NeoForge. The friends export skips a dependency that doesn't exist for
// this loader at all; itzg doesn't and stops the server start, so the check for server items counts it.
const project = (id: string, get: GetJson) => get(`${API}/project/${encodeURIComponent(id)}`).catch(() => null);
const otherLoader = async (id: string, loader: string | string[], get: GetJson) => {
  const p = await project(id, get);
  return !!p?.loaders && ![loader].flat().some(l => p.loaders.includes(l));
};

const LOADER: Record<string, string[]> = { shader: ['iris'], resourcepack: ['minecraft'], datapack: ['datapack'] };

/** Items with no file for this Minecraft version, or whose required dependencies (followed all the way down) have none.
 * Those would stop the server start and the export for friends. `missing` names the dependency that is the problem.
 * `mods` = Modrinth loaders whose files fit for mods/plugins (the server's software, or the friends' client loader). */
export async function incompatible<T extends { slug: string; type?: string }>(items: T[], mc: string, get: GetJson, server = false,
  refs?: Map<string, { id: string; sha1: string }>, mods = ['fabric']) {
  const cache = new Map<string, Promise<any>>();
  const loaderOfItem = (i: T) => (LOADER[i.type!] ?? mods).join();
  // Pack files: one bulk lookup per loader by hash instead of a request per project (big packs hit Modrinth's rate limit).
  if (refs) for (const loader of new Set(items.map(loaderOfItem))) {
    const group = items.filter(i => loaderOfItem(i) === loader && refs.has(i.slug)).map(i => refs.get(i.slug)!);
    if (!group.length) continue;
    const found = await get(`${API}/version_files/update`, { hashes: group.map(r => r.sha1), algorithm: 'sha1', loaders: loader.split(','), game_versions: [mc] });
    for (const [slug, r] of refs) if (group.includes(r)) for (const key of [slug, r.id]) cache.set(key + loader, Promise.resolve(found[r.sha1] ?? null));
  }
  const find = (id: string, loader: string) => {
    if (!cache.has(id + loader)) cache.set(id + loader, latest(id, mc, get, loader.split(',')));
    return cache.get(id + loader)!;
  };
  // Returns the first project on the way that has no fitting file, or null if everything fits.
  const blocker = async (id: string, loader: string, seen: Set<string>, dep = true): Promise<string | null> => {
    const v = await find(id, loader);
    if (!v) return dep && !server && await otherLoader(id, loader.split(','), get) ? null : id;
    for (const d of v.dependencies ?? []) {
      if (d.dependency_type !== 'required' || !d.project_id || seen.has(d.project_id)) continue;
      seen.add(d.project_id);
      const b = await blocker(d.project_id, mods.join(), seen);
      if (b) return b;
    }
    return null;
  };
  const found = await Promise.all(items.map(i => blocker(i.slug, loaderOfItem(i), new Set([i.slug]), false)));
  return Promise.all(items.flatMap((i, k) => {
    const b = found[k];
    if (!b) return [];
    if (b === i.slug) return [{ ...i, missing: undefined as string | undefined }];
    // Dependencies only come as project ids; show their name instead.
    return [project(b, get).then(p => ({ ...i, missing: (p?.title ?? b) as string | undefined }))];
  }));
}

export async function buildIndex(w: Server, get: GetJson, modsOnly = false) {
  // Required mods for friends, then optional client-only mods; dependencies follow their parent's env.
  const extras = modsOnly ? [] : (w.extras ?? []).filter(e => e.type !== 'datapack'); // datapacks only run on the server
  const client = clientLoader(loaderOf(w)); // plugin and vanilla servers: client mods stay Fabric
  const queue: { id: string; env: string; dir: string; loader: string; dep?: boolean }[] = [
    ...w.mods.filter(m => m.clientToo).map(m => ({ id: m.slug, env: 'required', dir: 'mods', loader: client })),
    ...w.clientMods.map(m => ({ id: m.slug, env: 'optional', dir: 'mods', loader: client })),
    // Shaders need Iris (which pulls in Sodium as its dependency).
    ...(extras.some(e => e.type === 'shader') || (!modsOnly && w.ownPacks?.some(p => p.type === 'shader')) ? [{ id: 'iris', env: 'optional', dir: 'mods', loader: client }] : []),
    ...extras.map(e => e.type === 'shader'
      ? { id: e.slug, env: 'optional', dir: 'shaderpacks', loader: 'iris' }
      : { id: e.slug, env: 'optional', dir: 'resourcepacks', loader: 'minecraft' }),
  ];
  const ownFiles = !modsOnly && w.ownPacks?.some(p => p.type !== 'datapack'); // added to the zip by the caller
  if (!queue.length && !ownFiles) throw new Error('Dieser Server braucht keine Mods bei Freunden');
  const seen = new Set<string>();
  const files = [];
  while (queue.length) {
    const { id, env, dir, loader, dep } = queue.shift()!;
    const v = await latest(id, w.version, get, loader);
    if (!v) {
      if (dep && await otherLoader(id, loader, get)) continue;
      throw new Error(`Keine passende Version von „${(await project(id, get))?.title ?? id}“ für Minecraft ${w.version}`);
    }
    if (seen.has(v.project_id)) continue;
    seen.add(v.project_id);
    const f = v.files.find((x: any) => x.primary) ?? v.files[0];
    files.push({
      path: `${dir}/${f.filename}`, hashes: { sha1: f.hashes.sha1, sha512: f.hashes.sha512 },
      env: { client: env, server: 'unsupported' }, downloads: [f.url], fileSize: f.size,
    });
    for (const d of v.dependencies ?? []) if (d.dependency_type === 'required' && d.project_id) queue.push({ id: d.project_id, env, dir: 'mods', loader: client, dep: true });
  }
  const loaderVersion = await clientLoaderVersion(client, w.version, get);
  return {
    formatVersion: 1, game: 'minecraft', versionId: new Date().toISOString().slice(0, 10), name: w.name,
    summary: `Mods für den Server „${w.name}“`, files,
    dependencies: { minecraft: w.version, [client === 'fabric' ? 'fabric-loader' : client]: loaderVersion },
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

/** All entries of a zip (stored or deflated), read from its central directory. */
export function unzip(zip: Buffer): Map<string, (max?: number) => Buffer> {
  const entries = new Map<string, (max?: number) => Buffer>();
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('Keine gültige .mrpack-Datei');
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = zip.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = zip.readUInt16LE(p + 10), size = zip.readUInt32LE(p + 20), local = zip.readUInt32LE(p + 42);
    const nlen = zip.readUInt16LE(p + 28);
    entries.set(zip.toString('utf8', p + 46, p + 46 + nlen), max => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (method !== 0 && method !== 8) throw new Error('Keine gültige .mrpack-Datei');
      if (max !== undefined && data.length > max) throw new Error('Keine gültige .mrpack-Datei');
      return method === 8 ? inflateRawSync(data, max === undefined ? {} : { maxOutputLength: max + 1 }) : data;
    });
    p += 46 + nlen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return entries;
}

type PostJson = (url: string, body?: unknown) => Promise<any>;
type Item = { slug: string; title: string };

/** Sorts the files of a modpack index into the server's lists, looked up on Modrinth by hash. */
export async function sortPack(index: any, api: PostJson) {
  const files: any[] = index.files ?? [];
  const byHash = await api(`${API}/version_files`, { hashes: files.map(f => f.hashes.sha1), algorithm: 'sha1' });
  const ids = [...new Set(Object.values(byHash).map((v: any) => v.project_id))];
  const projects: any[] = ids.length ? await api(`${API}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`) : [];
  const project = new Map(projects.map(p => [p.id, p]));
  const out = { mods: [] as (Item & { clientToo: boolean })[], clientMods: [] as Item[], extras: [] as (Item & { type: string })[],
    jars: [] as { name: string; url: string }[], skipped: [] as string[], refs: new Map<string, { id: string; sha1: string }>() };
  for (const f of files) {
    const proj = project.get(byHash[f.hashes.sha1]?.project_id);
    const p = proj && { slug: proj.slug, title: proj.title };
    if (proj) out.refs.set(proj.slug, { id: proj.id, sha1: f.hashes.sha1 });
    const dir = f.path.split('/')[0];
    const type = { shaderpacks: 'shader', resourcepacks: 'resourcepack', datapacks: 'datapack' }[dir as string];
    if (dir === 'mods' && !p && f.downloads?.[0]) out.jars.push({ name: f.path.split('/').pop(), url: f.downloads[0] });
    else if (!p) out.skipped.push(f.path);
    else if (type) out.extras.push({ ...p, type });
    // Packs often leave env out; the project's own sides on Modrinth decide then, like in the search.
    else if (f.env?.server === 'unsupported' || proj.server_side === 'unsupported') out.clientMods.push(p);
    else out.mods.push({ ...p, clientToo: (f.env?.client ?? proj.client_side) === 'required' });
  }
  return out;
}
