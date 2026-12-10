import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { state, save, getWorld, freePort, worldDir, type World } from './store.ts';
import { docker, status, startWorld, stopWorld, removeWorldContainer, rcon, cname, ensureWorldNetwork } from './docker.ts';
import * as backups from './backups.ts';
import * as playit from './playit.ts';
import { buildIndex, zipOne, unzip, sortPack, incompatible } from './mrpack.ts';
import { LOADERS, isLoader, loaderOf, clientLoader, versionsFor, switchLoader, moveFiles, type LoaderId } from './loaders.ts';

const app = express();
app.use(express.json());
// New dashboard (built from web/) on /, the old one stays on /alt as a backup.
app.use(express.static(path.join(import.meta.dirname, '../web/dist')));
app.use('/alt', express.static(path.join(import.meta.dirname, '../public')));

const UA = { 'user-agent': 'mcserver-dashboard/1.0' };
const API = 'https://api.modrinth.com/v2';
const busy = new Map<string, string>(); // world id -> 'starting' | 'stopping' | 'backup'
const errors = new Map<string, string>(); // world id -> last background error, shown in the UI
const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });
const str = (v: unknown, max = 100) => String(v ?? '').slice(0, max);
/** GET (or POST with a JSON body) to Modrinth; errors become a 400 the UI can show. */
async function modrinth(url: string, body?: unknown, tries = 3): Promise<any> {
  const r = await fetch(url, body === undefined ? { headers: UA } : { method: 'POST', headers: { ...UA, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // Rate limit (300 requests a minute): wait until Modrinth says it resets, then try again.
  if (r.status === 429 && tries > 1) {
    await new Promise(ok => setTimeout(ok, (Number(r.headers.get('x-ratelimit-reset')) || 10) * 1000));
    return modrinth(url, body, tries - 1);
  }
  if (!r.ok) throw bad(`Modrinth antwortet mit ${r.status}`);
  return r.json();
}

const online = new Map<string, number>(); // players online per running world, refreshed in the background
async function view(w: World) {
  const s = busy.get(w.id) ?? await status(w.id);
  return { ...w, status: s, online: s === 'running' ? online.get(w.id) : undefined, backups: backups.list(w.id).length, error: errors.get(w.id) };
}

// For Docker's HEALTHCHECK: healthy only if the dashboard answers and can reach Docker.
app.get('/healthz', async (_req, res) => {
  try { await docker.ping(); res.send('ok'); } catch { res.status(503).send('docker unreachable'); }
});

app.get('/api/status', async (_req, res) => {
  await playit.refreshAddresses(state.worlds);
  res.json({
    eula: process.env.EULA?.toUpperCase() === 'TRUE',
    hostIp: process.env.HOST_IP || '',
    playit: { connected: !!playit.secret(), claim: playit.claim },
    worlds: await Promise.all(state.worlds.map(view)),
  });
});

// Minecraft versions the chosen software has a build for; `checked: false` = its API was down, Mojang's list instead.
app.get('/api/versions', async (req, res) => {
  const loader = isLoader(req.query.loader) ? req.query.loader : 'fabric';
  res.json(await versionsFor(loader, UA));
});

function applySettings(w: World, b: any) {
  if (b.name !== undefined) w.name = str(b.name, 40) || w.name;
  if (b.version) w.version = str(b.version, 20);
  if (b.memory) {
    const gb = /^(\d{1,2})G$/.exec(b.memory)?.[1];
    if (!gb || +gb < 1 || +gb > 64) throw bad('RAM muss zwischen 1 und 64 GB liegen');
    w.memory = b.memory;
  }
  if ('address' in b) w.address = str(b.address, 120);
  if ('modpack' in b) w.modpack = b.modpack ? str(b.modpack, 120) : undefined;
  const s = b.settings ?? {};
  if (s.difficulty) w.settings.difficulty = ['peaceful', 'easy', 'normal', 'hard'].includes(s.difficulty) ? s.difficulty : 'normal';
  if (s.mode) w.settings.mode = ['survival', 'creative', 'adventure', 'spectator'].includes(s.mode) ? s.mode : 'survival';
  if ('seed' in s) w.settings.seed = str(s.seed, 40);
  if ('motd' in s) w.settings.motd = str(s.motd, 60);
  if (s.maxPlayers) w.settings.maxPlayers = Math.min(100, Math.max(1, Number(s.maxPlayers) || 10));
  for (const k of ['pvp', 'whitelist', 'onlineMode'] as const) if (k in s) w.settings[k] = !!s[k];
  // Only plain key=value lines; anything else would break server.properties.
  if ('properties' in s) w.settings.properties = str(s.properties, 4000).split(/\r?\n/).map(l => l.trim()).filter(l => /^[a-z0-9.-]+=/i.test(l)).join('\n');
}

app.post('/api/worlds', async (req, res) => {
  // Bringing back a deleted world: it gets its old id, so its backups show up again.
  const restoreId = req.body.restore ? backups.orphans().find(o => o.id === req.body.restore)?.id : undefined;
  if (req.body.restore && !restoreId) throw bad('Backup nicht gefunden');
  const w: World = {
    id: restoreId ?? randomBytes(3).toString('hex'), name: 'Neue Welt', version: '', memory: '3G', port: freePort(),
    settings: { difficulty: 'normal', mode: 'survival', seed: '', motd: '', maxPlayers: 10, pvp: true, whitelist: false, onlineMode: true },
    mods: [], clientMods: [], jars: [], lastBackup: Date.now(),
  };
  if (req.body.loader !== undefined) {
    if (!isLoader(req.body.loader)) throw bad('Unbekannte Server-Software');
    w.loader = req.body.loader;
  }
  applySettings(w, req.body);
  if (!w.version && !w.modpack) throw bad('Version fehlt');
  w.settings.motd ||= w.name;
  fs.mkdirSync(worldDir(w.id), { recursive: true });
  state.worlds.push(w);
  save();
  let tunnelError: string | undefined;
  if (playit.secret()) await playit.createTunnel(w).catch(e => { tunnelError = e.message; });
  if (restoreId) track(w, 'backup', () => backups.restore(w, backups.list(w.id)[0].file));
  res.json({ world: await view(w), tunnelError });
});

app.patch('/api/worlds/:id', async (req, res) => {
  const w = getWorld(req.params.id);
  const before = w.settings.whitelist;
  applySettings(w, req.body);
  save();
  // Whitelist can switch without a restart; the env var keeps it that way on the next start.
  if (w.settings.whitelist !== before && (await status(w.id)) === 'running') await rcon(w.id, `whitelist ${w.settings.whitelist ? 'on' : 'off'}`);
  res.json(await view(w));
});

app.delete('/api/worlds/:id', async (req, res) => {
  const w = getWorld(req.params.id);
  await removeWorldContainer(w.id);
  await playit.deleteTunnel(w);
  fs.rmSync(worldDir(w.id), { recursive: true, force: true });
  state.worlds = state.worlds.filter(x => x !== w);
  save();
  res.json({ ok: true }); // backups are kept on purpose
});

/** Runs a long action in the background and shows it as the world's status. */
function track(w: World, label: string, fn: () => Promise<unknown>) {
  if (busy.has(w.id)) throw bad(`Welt ist gerade beschäftigt (${busy.get(w.id)})`);
  busy.set(w.id, label);
  errors.delete(w.id);
  fn().catch(e => { console.error(`[${w.id}] ${label}:`, e); errors.set(w.id, e.message ?? String(e)); }).finally(() => busy.delete(w.id));
}

const stopAndBackup = async (w: World) => {
  const wasRunning = (await status(w.id)) !== 'stopped';
  await stopWorld(w.id);
  if (wasRunning) await backups.backup(w, false);
};

const POWER: Record<string, [string, (w: World) => Promise<unknown>]> = {
  start: ['starting', w => startWorld(w)],
  stop: ['stopping', w => stopAndBackup(w)],
  restart: ['starting', async w => { await stopAndBackup(w); await startWorld(w); }],
};
app.post('/api/worlds/:id/:action', (req, res, next) => {
  const p = POWER[req.params.action];
  if (!p) return next();
  const w = getWorld(req.params.id);
  if (req.params.action !== 'stop' && process.env.EULA?.toUpperCase() !== 'TRUE') throw bad('Minecraft-EULA nicht akzeptiert. Führe das install-Skript erneut aus.');
  track(w, p[0], () => p[1](w));
  res.json({ ok: true });
});

const stopAll = () => Promise.all(state.worlds.map(w => stopAndBackup(w).catch(e => console.error(e))));
app.post('/api/stop-all', async (_req, res) => {
  await stopAll();
  res.json({ ok: true });
});

// Stopping the dashboard container stops every world (with backup) and the playit agent too.
// compose gives us stop_grace_period for this; ensureAgent starts the agent again on the next start.
process.once('SIGTERM', async () => {
  console.log('Dashboard wird beendet, stoppe alle Welten ...');
  await stopAll();
  await docker.getContainer(playit.AGENT).stop().catch(() => {});
  process.exit(0);
});

const requireRunning = async (w: World) => {
  if ((await status(w.id)) === 'stopped') throw bad('Welt läuft nicht');
};

app.post('/api/worlds/:id/command', async (req, res) => {
  const w = getWorld(req.params.id);
  await requireRunning(w);
  res.json({ output: await rcon(w.id, str(req.body.command, 500).replace(/^\//, '')) });
});

const readJson = (file: string) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; } };
/** Names of players online, from rcon "There are 2 of a max of 20 players online: A, B". */
const onlineNames = async (w: World) => (await rcon(w.id, 'list').catch(() => '')).split(':')[1]?.split(',').map(s => s.trim()).filter(Boolean) ?? [];

app.get('/api/worlds/:id/players', async (req, res) => {
  const w = getWorld(req.params.id);
  res.json({
    online: (await status(w.id)) === 'running' ? await onlineNames(w) : [],
    whitelist: readJson(`${worldDir(w.id)}/whitelist.json`).map((p: any) => p.name),
    ops: readJson(`${worldDir(w.id)}/ops.json`).map((p: any) => p.name),
  });
});

const PLAYER_ACTIONS = ['whitelist add', 'whitelist remove', 'op', 'deop', 'kick', 'ban', 'pardon'];
app.post('/api/worlds/:id/players', async (req, res) => {
  const w = getWorld(req.params.id);
  const { action, name } = req.body;
  if (!PLAYER_ACTIONS.includes(action)) throw bad('Unbekannte Aktion');
  if (!/^\w{3,16}$/.test(name ?? '')) throw bad('Ungültiger Spielername');
  await requireRunning(w);
  res.json({ output: await rcon(w.id, `${action} ${name}`) });
});

// ---- Mods ----
app.get('/api/modrinth/search', async (req, res) => {
  const type = ['modpack', 'shader', 'resourcepack', 'datapack'].includes(req.query.type as string) ? req.query.type : 'mod';
  const software: LoaderId = isLoader(req.query.loader) ? req.query.loader : 'fabric';
  // Modrinth's search files plugins under project_type "plugin" (the project itself still says "mod").
  const facets = [[`project_type:${type === 'mod' && LOADERS[software].kind === 'plugins' ? 'plugin' : type}`]];
  // Mods: what runs on the server's software (Paper also takes Spigot/Bukkit plugins); modpacks: the friends' loader.
  const loaders = type === 'mod' ? LOADERS[software].modrinth : type === 'modpack' ? [clientLoader(software)] : null;
  if (loaders && !loaders.length) return res.json({ next: null, hits: [] }); // vanilla: no mods
  if (loaders) facets.push(loaders.map(l => `categories:${l}`));
  if (type === 'shader') facets.push(['categories:iris']); // friends load shaders with Iris
  const version = str(req.query.version, 20);
  if (version) facets.push([`versions:${version}`]);
  // Search facets match loader and version separately (Forge for 1.21 + Fabric for 1.20 counts as a hit),
  // so each hit is checked for a file with exactly this loader and version.
  const loader = loaders ?? [{ shader: 'iris', resourcepack: 'minecraft', datapack: 'datapack' }[type as string]];
  const fits = async (h: any) => !version || (await modrinth(`${API}/project/${h.project_id}/version?loaders=${encodeURIComponent(JSON.stringify(loader))}&game_versions=${encodeURIComponent(JSON.stringify([version]))}`)
    .catch(() => [])).length > 0;
  // Up to 3 Modrinth pages, so filtered-out hits don't leave the page empty.
  let offset = Math.max(0, Number(req.query.offset) || 0), next: number | null = null;
  const hits: any[] = [];
  for (let i = 0; i < 3 && hits.length < 15; i++) {
    const url = `${API}/search?limit=15&offset=${offset}&query=${encodeURIComponent(str(req.query.q))}&facets=${encodeURIComponent(JSON.stringify(facets))}`;
    const page: any[] = (await modrinth(url)).hits;
    const ok = await Promise.all(page.map(fits));
    hits.push(...page.filter((_, k) => ok[k]));
    offset += page.length;
    next = page.length === 15 ? offset : null;
    if (next === null) break;
  }
  res.json({ next, hits: hits.map((h: any) => ({
    slug: h.slug, title: h.title, description: h.description, icon: h.icon_url, downloads: h.downloads,
    clientOnly: h.server_side === 'unsupported',
    clientToo: h.client_side === 'required', // friends need it installed as well
  })) });
});

app.post('/api/worlds/:id/mods', async (req, res) => {
  const w = getWorld(req.params.id);
  const mod = { slug: str(req.body.slug, 80), title: str(req.body.title, 80), clientToo: !!req.body.clientToo };
  if (!/^[\w.-]+$/.test(mod.slug)) throw bad('Ungültiger Mod');
  const type = req.body.type;
  const extra = ['shader', 'resourcepack', 'datapack'].includes(type);
  const list: { slug: string }[] = extra ? (w.extras ??= []) : req.body.clientOnly ? w.clientMods : w.mods;
  if (!list.some(m => m.slug === mod.slug)) list.push(extra ? { slug: mod.slug, title: mod.title, type } : mod);
  save();
  res.json(await view(w));
});

app.delete('/api/worlds/:id/mods/:slug', async (req, res) => {
  const w = getWorld(req.params.id);
  w.mods = w.mods.filter(m => m.slug !== req.params.slug);
  w.clientMods = w.clientMods.filter(m => m.slug !== req.params.slug);
  w.extras = w.extras?.filter(m => m.slug !== req.params.slug);
  save();
  res.json(await view(w));
});

const upload = express.raw({ type: '*/*', limit: '500mb' });
app.post('/api/worlds/:id/jars', upload, async (req, res) => {
  const w = getWorld(req.params.id);
  const name = path.basename(str(req.query.name, 120));
  if (!/^[\w.+-]+\.jar$/.test(name)) throw bad('Nur .jar-Dateien (Name ohne Leerzeichen)');
  fs.mkdirSync(`${worldDir(w.id)}/uploads`, { recursive: true });
  fs.writeFileSync(`${worldDir(w.id)}/uploads/${name}`, req.body);
  if (!w.jars.includes(name)) w.jars.push(name);
  save();
  res.json(await view(w));
});

app.delete('/api/worlds/:id/jars/:name', async (req, res) => {
  const w = getWorld(req.params.id);
  const name = path.basename(req.params.name);
  w.jars = w.jars.filter(j => j !== name);
  fs.rmSync(`${worldDir(w.id)}/uploads/${name}`, { force: true });
  save();
  res.json(await view(w));
});

// What doesn't fit the world's Minecraft version stops the server start and the friends export, so it's caught up front.
app.get('/api/worlds/:id/check', async (req, res) => {
  const w = getWorld(req.params.id);
  res.json({ incompatible: w.version && !w.modpack ? await check(w, w.mods, w.clientMods, w.extras ?? []) : [] });
});

// Server mods and datapacks are checked the way itzg loads them, the rest the way the friends export does.
type Listed = { slug: string; title: string; type?: string };
const check = async (w: World, mods: Listed[], clientMods: Listed[], extras: Listed[], refs?: Map<string, { id: string; sha1: string }>) =>
  (await Promise.all([
    incompatible([...mods, ...extras.filter(e => e.type === 'datapack')], w.version, modrinth, true, refs, LOADERS[loaderOf(w)].modrinth),
    incompatible([...clientMods, ...extras.filter(e => e.type !== 'datapack')], w.version, modrinth, false, refs, [clientLoader(loaderOf(w))]),
  ])).flat();

// A .mrpack is unpacked in two steps: checkPack says what doesn't fit the world's version,
// then /packs/apply adds the rest. Each mod, shader and resource pack goes into its own list.
const pending = new Map<string, { world: string; apply: () => Promise<unknown> }>();
async function checkPack(w: World, file: Buffer, slug?: string) {
  const l = LOADERS[loaderOf(w)];
  if (l.kind !== 'mods') throw bad(`Modpacks gibt es nur für Fabric, Forge und NeoForge, nicht für ${l.name}`);
  let zip: ReturnType<typeof unzip>, index: any;
  try { zip = unzip(file); index = JSON.parse(zip.get('modrinth.index.json')!().toString()); } catch { throw bad('Keine gültige .mrpack-Datei'); }
  const p = await sortPack(index, modrinth);
  const notOk = w.version ? await check(w, p.mods, p.clientMods, p.extras, p.refs) : [];
  const skip = new Set(notOk.map(i => i.slug));
  const fit = <T extends { slug: string }>(l: T[]) => l.filter(i => !skip.has(i.slug));
  const token = randomBytes(8).toString('hex');
  pending.set(token, { world: w.id, apply: () => importPack(w, zip, index, { ...p, mods: fit(p.mods), clientMods: fit(p.clientMods), extras: fit(p.extras) }, slug) });
  setTimeout(() => pending.delete(token), 15 * 60_000);
  return { token, name: str(index.name, 80) || 'Modpack', incompatible: notOk };
}

app.post('/api/worlds/:id/packs/apply', async (req, res) => {
  const p = pending.get(str(req.body.token, 20));
  if (!p || p.world !== req.params.id) throw bad('Abgelaufen. Füge das Modpack bitte noch einmal hinzu.');
  pending.delete(str(req.body.token, 20));
  res.json(await p.apply());
});

// The pack remembers what it added, so removing it takes exactly that out again.
async function importPack(w: World, zip: ReturnType<typeof unzip>, index: any, p: Awaited<ReturnType<typeof sortPack>>, slug?: string) {
  const added = { slugs: [] as string[], jars: [] as string[], uses: [] as string[], usesJars: [] as string[] };
  const all = [...w.mods, ...w.clientMods, ...(w.extras ??= [])];
  // Only what the world doesn't have in any list yet counts as added by this pack.
  const merge = (list: { slug: string }[], items: { slug: string }[]) => {
    for (const i of items) {
      added.uses.push(i.slug);
      if (!all.some(x => x.slug === i.slug)) { list.push(i); all.push(i); added.slugs.push(i.slug); }
    }
  };
  merge(w.mods, p.mods);
  merge(w.clientMods, p.clientMods);
  merge(w.extras, p.extras);
  // Mods that aren't on Modrinth: downloaded or bundled jars go to the uploads.
  fs.mkdirSync(`${worldDir(w.id)}/uploads`, { recursive: true });
  const saveJar = (name: string, data: Buffer) => {
    if (!/^[\w.+-]+\.jar$/.test(name)) return p.skipped.push(name);
    added.usesJars.push(name);
    if (w.jars.includes(name)) return;
    fs.writeFileSync(`${worldDir(w.id)}/uploads/${name}`, data);
    w.jars.push(name);
    added.jars.push(name);
  };
  for (const j of p.jars) {
    const r = j.url.startsWith('https://') ? await fetch(j.url, { headers: UA }).catch(() => null) : null;
    if (r?.ok) saveJar(j.name, Buffer.from(await r.arrayBuffer())); else p.skipped.push(j.name);
  }
  for (const [name, read] of zip) if (/^(server-)?overrides\/mods\/[^/]+\.jar$/.test(name)) saveJar(path.basename(name), read());
  const mc = str(index.dependencies?.minecraft, 20);
  (w.packs ??= []).push({ name: str(index.name, 80) || 'Modpack', mc, slug, count: added.slugs.length + added.jars.length, date: Date.now(), ...added });
  save();
  return { world: await view(w), skipped: p.skipped, mc };
}

app.post('/api/worlds/:id/mrpack', upload, async (req, res) => {
  res.json(await checkPack(getWorld(req.params.id), req.body));
});

// Modrinth modpack: the newest .mrpack for the world's version (newest at all only if the world has none), unpacked the same way.
app.post('/api/worlds/:id/modpacks', async (req, res) => {
  const w = getWorld(req.params.id);
  const slug = str(req.body.slug, 80);
  if (!/^[\w.-]+$/.test(slug)) throw bad('Ungültiges Modpack');
  if (w.packs?.some(p => p.slug === slug)) throw bad('Dieses Modpack ist schon drin');
  const l = LOADERS[loaderOf(w)];
  if (l.kind !== 'mods') throw bad(`Modpacks gibt es nur für Fabric, Forge und NeoForge, nicht für ${l.name}`);
  const all: any[] = await modrinth(`${API}/project/${slug}/version?loaders=${encodeURIComponent(JSON.stringify(l.modrinth))}`);
  const v = w.version ? all.find(x => x.game_versions.includes(w.version)) : all[0];
  const f = v?.files.find((x: any) => x.primary) ?? v?.files[0];
  if (!f) throw bad(`Keine ${l.name}-Version von diesem Modpack${w.version ? ` für Minecraft ${w.version}` : ''} gefunden`);
  const r = await fetch(f.url, { headers: UA });
  if (!r.ok) throw bad(`Modrinth antwortet mit ${r.status}`);
  res.json(await checkPack(w, Buffer.from(await r.arrayBuffer()), slug));
});

app.delete('/api/worlds/:id/packs/:date', async (req, res) => {
  const w = getWorld(req.params.id);
  const p = w.packs?.find(x => x.date === Number(req.params.date));
  if (!p) throw bad('Modpack nicht gefunden');
  w.packs = w.packs!.filter(x => x !== p);
  // What another modpack also contains stays, and now counts as added by that pack.
  const keep = (name: string, owned: 'slugs' | 'jars', uses: 'uses' | 'usesJars') => {
    const other = w.packs!.find(o => (o[uses] ?? o[owned])?.includes(name));
    if (other) { (other[owned] ??= []).push(name); other.count++; }
    return !!other;
  };
  const slugs = (p.slugs ?? []).filter(s => !keep(s, 'slugs', 'uses'));
  const jars = (p.jars ?? []).filter(j => !keep(j, 'jars', 'usesJars'));
  const gone = (x: { slug: string }) => !slugs.includes(x.slug);
  w.mods = w.mods.filter(gone);
  w.clientMods = w.clientMods.filter(gone);
  w.extras = w.extras?.filter(gone);
  for (const j of jars) fs.rmSync(`${worldDir(w.id)}/uploads/${j}`, { force: true });
  w.jars = w.jars.filter(j => !jars.includes(j));
  save();
  res.json(await view(w));
});

// Modpack for friends: the uploaded pack itself, or one built from the mods they need.
app.get('/api/worlds/:id/friends.mrpack', async (req, res) => {
  const w = getWorld(req.params.id);
  const modsOnly = req.query.only === 'mods';
  const file = `${w.name.replace(/[^\w-]+/g, '_') || w.id}${modsOnly ? '-mods' : ''}.mrpack`;
  if (w.modpack === '/data/modpack.mrpack') return res.attachment(file).sendFile(`${worldDir(w.id)}/modpack.mrpack`);
  if (w.modpack) throw bad('Freunde installieren dasselbe Modpack von Modrinth');
  const index = await buildIndex(w, modrinth, modsOnly).catch(e => { throw e.status ? e : bad(e.message); });
  res.attachment(file).type('application/x-modrinth-modpack+zip').send(zipOne('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2))));
});

// ---- Server software ----
// Backup first, then park what doesn't fit and move folders (loaders.ts switchLoader). The answer comes right away,
// the work runs in the background like a stop; if the backup fails nothing is switched.
app.post('/api/worlds/:id/loader', async (req, res) => {
  const w = getWorld(req.params.id);
  const to = req.body.loader;
  if (!isLoader(to)) throw bad('Unbekannte Server-Software');
  if (to === loaderOf(w)) throw bad(`Die Welt läuft schon mit ${LOADERS[to].name}`);
  if (w.modpack) throw bad('Bei einer Modpack-Welt legt das Modpack die Software fest');
  if ((await status(w.id)) !== 'stopped' || busy.has(w.id)) throw bad('Welt zuerst stoppen');
  const version = str(req.body.version || w.version, 20);
  if (!(await versionsFor(to, UA)).versions.includes(version)) throw bad(`${LOADERS[to].name} gibt es nicht für Minecraft ${version}`);
  // Server mods that also run on the new software stay (e.g. Paper -> Purpur keeps all plugins).
  const target = LOADERS[to].modrinth;
  const notOk = target.length ? new Set((await incompatible(w.mods, version, modrinth, true, undefined, target)).map(i => i.slug)) : null;
  const stay = new Set(w.mods.filter(m => notOk && !notOk.has(m.slug)).map(m => m.slug));
  const preview = switchLoader(structuredClone(w), to, version, stay); // what parks and comes back, for the toast
  const from = loaderOf(w);
  track(w, 'backup', async () => {
    await backups.backup(w, false);
    moveFiles(worldDir(w.id), from, to);
    switchLoader(w, to, version, stay);
    save();
  });
  res.json(preview);
});

// ---- Backups ----
app.get('/api/orphan-backups', (_req, res) => { res.json(backups.orphans()); });
app.get('/api/worlds/:id/backups', (req, res) => { res.json(backups.list(getWorld(req.params.id).id)); });

app.post('/api/worlds/:id/backups', async (req, res) => {
  const w = getWorld(req.params.id);
  const running = (await status(w.id)) === 'running';
  track(w, 'backup', () => backups.backup(w, running));
  res.json({ ok: true });
});

app.post('/api/worlds/:id/backups/:file/restore', async (req, res) => {
  const w = getWorld(req.params.id);
  if ((await status(w.id)) !== 'stopped' || busy.has(w.id)) throw bad('Welt zuerst stoppen');
  backups.checkFile(req.params.file);
  // Safety copy of the current state first, so a wrong restore can be undone.
  track(w, 'backup', async () => { await backups.backup(w, false); await backups.restore(w, req.params.file); });
  res.json({ ok: true });
});

app.delete('/api/worlds/:id/backups/:file', (req, res) => {
  backups.remove(getWorld(req.params.id), req.params.file);
  res.json({ ok: true });
});

// ---- playit ----
app.post('/api/playit/claim', (_req, res) => { res.json(playit.startClaim()); });

app.post('/api/worlds/:id/tunnel', async (req, res) => {
  const w = getWorld(req.params.id);
  if (!playit.secret()) throw bad('playit.gg ist noch nicht verbunden');
  await playit.createTunnel(w);
  res.json(await view(w));
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (!err.status) console.error(err);
  res.status(err.status ?? 500).json({ error: err.message ?? String(err) });
});

// ---- Live console over WebSocket: /ws/console/<id> ----
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
wss.on('connection', async (ws, req) => {
  const id = req.url?.match(/^\/ws\/console\/(\w+)$/)?.[1];
  if (!id || !state.worlds.some(w => w.id === id)) return ws.close();
  try {
    const stream: any = await docker.getContainer(cname(id)).logs({ follow: true, stdout: true, stderr: true, tail: 300 });
    stream.on('data', (d: Buffer) => ws.send(d.toString()));
    stream.on('end', () => ws.close());
    ws.on('close', () => stream.destroy());
  } catch {
    ws.send('Welt läuft nicht.\n');
    ws.close();
  }
});

// Player counts for the overview cards; rcon-cli is an exec per world, so not on every 3 s poll.
setInterval(async () => {
  for (const w of state.worlds) {
    if ((await status(w.id)) === 'running') online.set(w.id, (await onlineNames(w)).length);
    else online.delete(w.id);
  }
}, 10_000);

// Backup running worlds every 6 hours.
setInterval(async () => {
  for (const w of state.worlds) {
    if (busy.has(w.id) || Date.now() - (w.lastBackup ?? 0) < 6 * 3600_000) continue;
    if ((await status(w.id)) === 'running') track(w, 'backup', () => backups.backup(w, true));
  }
}, 10 * 60_000);

playit.ensureAgent().catch(e => console.error('playit agent:', e.message));
for (const w of state.worlds) ensureWorldNetwork(w).catch(e => console.error(`[${w.id}] network:`, e.message));
server.listen(8080, () => console.log('Dashboard läuft auf http://localhost:8080'));
