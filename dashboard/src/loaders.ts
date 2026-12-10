// Server software a server can run on. itzg/minecraft-server installs each one, we only pick TYPE and friends.
// Why each entry looks the way it does: docs/server-software.md.
import fs from 'node:fs';

export type LoaderId = 'fabric' | 'forge' | 'neoforge' | 'vanilla' | 'paper' | 'purpur' | 'spigot' | 'bukkit' | 'magma';
type Loader = {
  name: string;
  type: string;                                  // itzg TYPE
  kind: 'mods' | 'plugins' | 'none' | 'hybrid';  // hybrid = Forge mods from Modrinth plus plugins as uploaded jars
  modrinth: string[];                            // Modrinth loaders whose files run on it
  layout: 'vanilla' | 'bukkit';                  // bukkit: nether/end live in world_nether/ and world_the_end/
  client: 'fabric' | 'forge' | 'neoforge' | null; // what friends need; null = plain Minecraft
  env?: Record<string, string>;
  experimental?: string;                         // why it may not start
};

export const LOADERS: Record<LoaderId, Loader> = {
  fabric: { name: 'Fabric', type: 'FABRIC', kind: 'mods', modrinth: ['fabric'], layout: 'vanilla', client: 'fabric' },
  forge: { name: 'Forge', type: 'FORGE', kind: 'mods', modrinth: ['forge'], layout: 'vanilla', client: 'forge' },
  neoforge: { name: 'NeoForge', type: 'NEOFORGE', kind: 'mods', modrinth: ['neoforge'], layout: 'vanilla', client: 'neoforge' },
  vanilla: { name: 'Vanilla', type: 'VANILLA', kind: 'none', modrinth: [], layout: 'vanilla', client: null },
  paper: { name: 'Paper', type: 'PAPER', kind: 'plugins', modrinth: ['paper', 'spigot', 'bukkit'], layout: 'bukkit', client: null },
  purpur: { name: 'Purpur', type: 'PURPUR', kind: 'plugins', modrinth: ['purpur', 'paper', 'spigot', 'bukkit'], layout: 'bukkit', client: null },
  // getbukkit.org no longer serves downloads, so Spigot is built with BuildTools on the first start (5-10 min).
  spigot: { name: 'Spigot', type: 'SPIGOT', kind: 'plugins', modrinth: ['spigot', 'bukkit'], layout: 'bukkit', client: null,
    env: { BUILD_FROM_SOURCE: 'true' }, experimental: 'Der erste Start baut Spigot und dauert 5–10 Minuten.' },
  bukkit: { name: 'Bukkit', type: 'BUKKIT', kind: 'plugins', modrinth: ['bukkit'], layout: 'bukkit', client: null,
    experimental: 'Bukkit lässt sich nicht mehr automatisch herunterladen und startet meist nicht. Nimm Paper, das lädt alle Bukkit-Plugins.' },
  // Magma itself ended; itzg points to Ketting as its successor for 1.20.1+ (Forge + Bukkit plugins).
  magma: { name: 'Magma (Ketting)', type: 'KETTING', kind: 'hybrid', modrinth: ['forge'], layout: 'bukkit', client: 'forge',
    env: { MODRINTH_LOADER: 'forge' }, // itzg can't tell which Modrinth loader a hybrid wants
    experimental: 'Magma wird nicht mehr entwickelt, gestartet wird der Nachfolger Ketting. Nur Minecraft 1.20.1.' },
};

export const isLoader = (x: unknown): x is LoaderId => typeof x === 'string' && Object.hasOwn(LOADERS, x);
/** Servers from before loaders existed run Fabric. */
export const loaderOf = (w: { loader?: LoaderId }): LoaderId => w.loader ?? 'fabric';
/** Modrinth loader for what friends install (client mods, shaders): Fabric unless the server needs another. */
export const clientLoader = (id: LoaderId) => LOADERS[id].client ?? 'fabric';

/** Newest first: 26.1 > 1.21.11 > 1.21.4 > 1.21. */
export const cmpVersion = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};
const releases = (list: string[]) => [...new Set(list.filter(v => /^\d+(\.\d+)+$/.test(v)))].sort(cmpVersion);

// ---- Version lists, parsed from each project's own API (pure, so they are tested with frozen samples) ----
export const parse = {
  fabric: (j: any[]) => releases(j.filter(v => v.stable).map(v => v.version)),
  mojang: (j: any) => releases(j.versions.filter((v: any) => v.type === 'release').map((v: any) => v.id)),
  forge: (j: any) => releases(Object.keys(j.promos).map(k => k.replace(/-(latest|recommended)$/, ''))),
  paper: (j: any) => releases(Object.values(j.versions).flat() as string[]),
  purpur: (j: any) => releases(j.versions),
  neoforge: (xml: string) => releases([...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m => neoforgeMc(m[1])).filter(Boolean) as string[]),
};

/** NeoForge 21.1.268 is for Minecraft 1.21.1, 21.0.x for 1.21, 26.1.2.5 for 26.1.2 (new year-based numbers). Betas don't count. */
export function neoforgeMc(v: string) {
  if (v.includes('-')) return null;
  const [a, b, c] = v.split('.');
  if (+a >= 26) return c && c !== '0' ? `${a}.${b}.${c}` : `${a}.${b}`;
  return b === '0' ? `1.${a}` : `1.${a}.${b}`;
}

const SOURCES: Record<string, [string, (body: any) => string[], 'json' | 'text']> = {
  fabric: ['https://meta.fabricmc.net/v2/versions/game', parse.fabric, 'json'],
  mojang: ['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', parse.mojang, 'json'],
  forge: ['https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', parse.forge, 'json'],
  neoforge: ['https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', parse.neoforge, 'text'],
  paper: ['https://fill.papermc.io/v3/projects/paper', parse.paper, 'json'],
  purpur: ['https://api.purpurmc.org/v2/purpur', parse.purpur, 'json'],
};
const SOURCE_OF: Record<LoaderId, string | string[]> = {
  fabric: 'fabric', forge: 'forge', neoforge: 'neoforge', paper: 'paper', purpur: 'purpur',
  vanilla: 'mojang', spigot: 'mojang', bukkit: 'mojang', magma: ['1.20.1'],
};

const cache = new Map<LoaderId, { versions: string[]; checked: boolean }>();
/** Minecraft versions the software has a build for. If its API is down: Mojang's list, marked unchecked. */
export async function versionsFor(id: LoaderId, headers: Record<string, string>) {
  if (cache.has(id)) return cache.get(id)!;
  const src = SOURCE_OF[id];
  if (Array.isArray(src)) return { versions: src, checked: true };
  const get = async (name: string) => {
    const [url, fn, as] = SOURCES[name];
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return fn(as === 'json' ? await r.json() : await r.text());
  };
  let out;
  try { out = { versions: await get(src), checked: true }; }
  catch (e) {
    console.error(`Versionsliste ${id}:`, (e as Error).message);
    out = { versions: await get('mojang'), checked: false };
  }
  if (out.checked) cache.set(id, out); // retry next time if it failed
  return out;
}

/** Loader version for the friends' modpack (Forge/NeoForge); Fabric's comes from its own meta API. */
export async function clientLoaderVersion(id: 'fabric' | 'forge' | 'neoforge', mc: string, get: (url: string) => Promise<any>) {
  if (id === 'fabric') {
    const l: any[] = await get('https://meta.fabricmc.net/v2/versions/loader');
    return (l.find(x => x.stable) ?? l[0]).version as string;
  }
  if (id === 'forge') {
    const p = (await get(SOURCES.forge[0])).promos;
    const v = p[`${mc}-recommended`] ?? p[`${mc}-latest`];
    if (!v) throw new Error(`Kein Forge für Minecraft ${mc}`);
    return v as string;
  }
  const xml: string = await (await fetch(SOURCES.neoforge[0])).text();
  const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m => m[1]).filter(v => neoforgeMc(v) === mc);
  if (!all.length) throw new Error(`Kein NeoForge für Minecraft ${mc}`);
  return all.sort(cmpVersion)[0];
}

// ---- Switching ----
type Mod = { slug: string; title: string; clientToo?: boolean };
export type Parked = { mods: Mod[]; clientMods: Mod[]; jars: string[]; packs: any[] };
type Switchable = { id: string; loader?: LoaderId; version: string; mods: Mod[]; clientMods: Mod[]; jars: string[]; packs?: any[]; stash?: Partial<Record<LoaderId, Parked>> };

/**
 * Switches a server's lists to another software. Nothing is deleted: mods/plugins that don't run on the new one,
 * client mods for another client loader and all uploaded jars go to w.stash[old]; whatever was parked for the new
 * one comes back. `stay` = slugs of server mods that also run on the new software. Files: moveFiles.
 */
export function switchLoader(w: Switchable, to: LoaderId, version: string, stay: Set<string>) {
  const from = loaderOf(w);
  const sameClient = clientLoader(from) === clientLoader(to);
  const back = w.stash?.[to];
  const parked: Parked = { mods: w.mods.filter(m => !stay.has(m.slug)), clientMods: sameClient ? [] : w.clientMods, jars: w.jars, packs: w.packs ?? [] };
  const merge = <T extends { slug: string }>(a: T[], b: T[] = []) => [...a, ...b.filter(x => !a.some(y => y.slug === x.slug))];
  w.mods = merge(w.mods.filter(m => stay.has(m.slug)), back?.mods);
  w.clientMods = merge(sameClient ? w.clientMods : [], back?.clientMods);
  w.jars = back?.jars ?? [];
  w.packs = back?.packs ?? [];
  w.stash = { ...w.stash, [from]: parked };
  delete w.stash[to];
  w.loader = to;
  w.version = version;
  return { parked: [...parked.mods, ...parked.clientMods].map(m => m.title).concat(parked.jars), restored: [...(back?.mods ?? []), ...(back?.clientMods ?? [])].map(m => m.title).concat(back?.jars ?? []) };
}

/** Files of a stopped server when it switches software:
 * - the jars itzg put in mods/ and plugins/ move to mods.<old>/ and plugins.<old>/ (re-downloaded anyway);
 *   plugin data folders like plugins/LuckPerms/ stay, so switching back keeps them,
 * - nether and end move back into world/ when leaving a Bukkit-style server. */
export function moveFiles(dir: string, from: LoaderId, to: LoaderId) {
  for (const sub of ['mods', 'plugins']) {
    const jars = fs.existsSync(`${dir}/${sub}`) ? fs.readdirSync(`${dir}/${sub}`).filter(f => f.endsWith('.jar')) : [];
    if (!jars.length) continue;
    fs.rmSync(`${dir}/${sub}.${from}`, { recursive: true, force: true }); // older parked copy, only re-downloadable jars
    fs.mkdirSync(`${dir}/${sub}.${from}`);
    for (const f of jars) fs.renameSync(`${dir}/${sub}/${f}`, `${dir}/${sub}.${from}/${f}`);
  }
  // itzg's lists of what it installed; without the files they would only confuse the next sync.
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (/^\..*manifest.*\.json$/i.test(f)) fs.rmSync(`${dir}/${f}`);
  if (LOADERS[from].layout === 'bukkit' && LOADERS[to].layout === 'vanilla') toVanillaLayout(dir);
}

/** Paper & co. keep nether/end in world_nether/DIM-1 and world_the_end/DIM1; vanilla-style servers want them in world/.
 * Going the other way Paper migrates by itself. An existing target is renamed, never deleted. */
export function toVanillaLayout(dir: string) {
  for (const [src, dim] of [['world_nether', 'DIM-1'], ['world_the_end', 'DIM1']]) {
    const from = `${dir}/${src}/${dim}`, to = `${dir}/world/${dim}`;
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(`${dir}/world`, { recursive: true });
    if (fs.existsSync(to)) fs.renameSync(to, `${to}.alt-${Date.now()}`);
    fs.renameSync(from, to);
  }
}
