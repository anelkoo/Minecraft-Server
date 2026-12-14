import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer } from 'ws';
import { state, save, getServer, freePort, freeIp, checkPort, serverDir, type Server } from './store.ts';
import { docker, status, startServer, stopServer, removeServerContainer, rcon, onlineCount, cname, serverIp, ensureServerNetwork, startProgress } from './docker.ts';
import * as backups from './backups.ts';
import * as logs from './logs.ts';
import * as files from './files.ts';
import * as packfiles from './packfiles.ts';
import * as playit from './playit.ts';
import { allowed, isLocal } from './guard.ts';
import * as remote from './remote.ts';
import * as oauth from './oauth.ts';
import * as passkeys from './passkeys.ts';
import * as auth from './accounts.ts';
import { can, patchNeeds, rightsOf, ruleFor } from './access.ts';
import { AREAS, type Rights } from './roles.ts';
import { quiet, quietStream } from './console.ts';
import { playerCommand, refused } from './players.ts';
import { buildIndex, zipOne, unzip, sortPack, incompatible } from './mrpack.ts';
import { LOADERS, isLoader, loaderOf, clientLoader, versionsFor, switchLoader, moveFiles, type LoaderId } from './loaders.ts';

const app = express();
app.use((req, res, next) => (allowed(req.headers, remote.publicHost()) ? next() : res.status(403).end()));
app.use(express.json());
// New dashboard (built from web/) on /, the old one stays on /alt as a backup.
app.use(express.static(path.join(import.meta.dirname, '../web/dist')));
app.use('/alt', express.static(path.join(import.meta.dirname, '../public')));

// Static files are served above; everything below needs what access.ts says.
const denied = () => Object.assign(new Error('Dazu fehlt dir das Recht'), { status: 403 });
app.use((req, res, next) => {
  const { rule, serverId } = ruleFor(req.method, req.path);
  if (rule === 'public') return next();
  const user = auth.sessionUser(req.headers.cookie);
  if (!user) return res.status(401).json({ error: 'Bitte neu anmelden' });
  res.locals.user = user;
  if (rule === 'admin' ? !user.isAdmin : rule !== 'user' && !can(user, serverId!, ...rule)) throw denied();
  next();
});

// ---- Accounts ----
// Whether the browser came over HTTPS. Not from X-Forwarded-Proto, which any client can send.
const secure = (req: express.Request) => req.headers.host === remote.publicHost();
const startSession = (req: express.Request, res: express.Response, user: auth.User) =>
  res.cookie('session', auth.newSession(user.id), { httpOnly: true, sameSite: 'lax', secure: secure(req), maxAge: auth.SESSION_DAYS * 86400_000 });
function signIn(req: express.Request, res: express.Response, user: auth.User) {
  startSession(req, res, user);
  res.json({ ok: true });
}
const meOf = (user?: auth.User) => user ? { name: user.name, isAdmin: user.isAdmin, prefs: user.prefs, logins: Object.keys(user.logins ?? {}), hasPassword: !!user.passwordHash, passkeys: (user.passkeys ?? []).map(({ id, name = '', created, rpId }) => ({ id, name, created, rpId })), totp: !!user.totp } : null;

app.get('/api/me', (req, res) => {
  res.json({ setup: !auth.accounts().users.length, providers: oauth.available(), user: meOf(auth.sessionUser(req.headers.cookie)) });
});
// First start: whoever sets up the dashboard becomes its admin. Gone as soon as there is a user.
let settingUp = false;
app.post('/api/setup', async (req, res) => {
  if (!isLocal(req.headers.host)) throw denied(); // the first admin is only ever created on this computer
  if (settingUp || auth.accounts().users.length) throw bad('Es gibt schon einen Admin');
  settingUp = true;
  try { signIn(req, res, await auth.createUser(req.body?.name, req.body?.password, true)); } finally { settingUp = false; }
});
app.post('/api/login', async (req, res) => {
  const user = await auth.login(req.body?.name, req.body?.password, req.body?.code);
  if (user === 'code') return res.json({ code: true });
  signIn(req, res, user);
});
app.post('/api/logout', (req, res) => {
  auth.endSession(req.headers.cookie);
  res.clearCookie('session').json({ ok: true });
});
// Sign in with Google, GitHub or Discord, or link one when already signed in. The outcome goes back to the page as ?login=…
app.get('/api/oauth/:provider/start', (req, res) => {
  const { provider } = req.params;
  if (!oauth.configured(provider)) return res.redirect('/');
  let join: oauth.Join | undefined;
  if (req.query.invite) {
    const token = str(req.query.invite, 64);
    try {
      auth.findInvite(token);
      join = { token, name: auth.checkName(str(req.query.name, 64)) };
    } catch { return res.redirect(`/?login=refused&with=${provider}#/invite/${encodeURIComponent(token)}`); }
  }
  const redirect = `${secure(req) ? 'https' : 'http'}://${req.headers.host}/api/oauth/${provider}/callback`;
  const { state, url } = oauth.begin(provider, redirect, join ? undefined : auth.sessionUser(req.headers.cookie)?.id, join);
  res.cookie('oauth_state', state, { httpOnly: true, sameSite: 'lax', secure: secure(req), maxAge: 10 * 60_000 }).redirect(url);
});
app.get('/api/oauth/:provider/callback', async (req, res) => {
  const { provider } = req.params;
  if (!oauth.configured(provider)) return res.redirect('/');
  const done = (outcome: string, token?: string) => res.redirect(`/?login=${outcome}&with=${provider}${token ? `#/invite/${encodeURIComponent(token)}` : ''}`);
  const cookie = /(?:^|;\s*)oauth_state=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  res.clearCookie('oauth_state');
  let who: Awaited<ReturnType<typeof oauth.finish>>;
  try { who = await oauth.finish(provider, req.query, cookie); }
  catch (e) { console.error(`${provider} sign-in:`, (e as Error).message); return done('failed'); }
  if (who.userId) {
    // Linking: still the same user in this browser.
    if (auth.sessionUser(req.headers.cookie)?.id !== who.userId) return done('failed');
    try { auth.setLogin(who.userId, provider, who.sub, oauth.nameOf(provider)); } catch { return done('taken'); }
    return done('linked');
  }
  let user = auth.userByLogin(provider, who.sub);
  if (who.join) {
    if (user) return done('taken', who.join.token);
    try { user = await auth.register(who.join.token, who.join.name, undefined, { provider, sub: who.sub }); }
    catch { return done('refused', who.join.token); }
  }
  if (!user) return done('unknown');
  startSession(req, res, user);
  res.redirect('/');
});

// Passkeys: signing in with one, and adding one to the own account.
app.post('/api/passkey/options', (req, res) => {
  const options = passkeys.loginOptions();
  res.cookie('passkey', options.challenge, { httpOnly: true, sameSite: 'strict', secure: secure(req), maxAge: 5 * 60_000 }).json(options);
});
app.post('/api/passkey/login', (req, res) => {
  const expected = /(?:^|;\s*)passkey=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  signIn(req, res, passkeys.login(req.body, req.headers.origin, expected));
});
app.post('/api/me/passkeys/options', (_req, res) => { res.json(passkeys.registerOptions(res.locals.user.id)); });
app.post('/api/me/passkeys', (req, res) => { passkeys.register(res.locals.user.id, req.body, req.headers.origin); res.json({ ok: true }); });
app.delete('/api/me/passkeys', (_req, res) => { auth.dropPasskeys(res.locals.user.id); res.json({ ok: true }); });
app.post('/api/me/passkeys/:id', (req, res) => { auth.renamePasskey(res.locals.user.id, req.params.id, req.body?.name); res.json({ ok: true }); });
app.delete('/api/me/passkeys/:id', (req, res) => { auth.dropPasskey(res.locals.user.id, req.params.id); res.json({ ok: true }); });
app.delete('/api/users/:id/passkeys', (req, res) => { auth.dropPasskeys(req.params.id); res.json({ ok: true }); });

// Second factor for the password: a code from an authenticator app. Passkeys and the other services don't ask for it.
app.post('/api/me/totp/options', (_req, res) => {
  const secret = auth.newTotpSecret();
  res.json({ secret, uri: `otpauth://totp/McServer:${encodeURIComponent(res.locals.user.name)}?secret=${secret}&issuer=McServer` });
});
app.post('/api/me/totp', (req, res) => { auth.enableTotp(res.locals.user.id, req.body?.secret, req.body?.code); res.json({ ok: true }); });
app.delete('/api/me/totp', (req, res) => {
  auth.useTotp(res.locals.user.id, req.body?.code); // whoever finds the browser open can't turn it off
  auth.dropTotp(res.locals.user.id);
  res.json({ ok: true });
});
app.delete('/api/users/:id/totp', (req, res) => { auth.dropTotp(req.params.id); res.json({ ok: true }); });

// Invite links: admins make them, whoever has one can create an account with its role.
app.get('/api/invites', (_req, res) => { res.json(auth.accounts().invites.filter(i => i.usesLeft > 0 && i.expires > Date.now()).map(({ hash, ...i }) => i)); });
app.post('/api/invites', (req, res) => {
  const server = getServer(str(req.body?.serverId));
  res.json({ token: auth.createInvite(server.id, str(req.body?.roleId), req.body?.uses, req.body?.days) });
});
app.delete('/api/invites/:id', (req, res) => { auth.dropInvite(req.params.id); res.json({ ok: true }); });
app.get('/api/invites/:token', (req, res) => { res.json({ server: getServer(auth.findInvite(req.params.token).serverId).name }); });
app.post('/api/invites/:token/register', async (req, res) => signIn(req, res, await auth.register(req.params.token, req.body?.name, req.body?.password)));

app.delete('/api/me/logins/:provider', (req, res) => { auth.setLogin(res.locals.user.id, req.params.provider, null); res.json({ ok: true }); });
app.delete('/api/users/:id/logins/:provider', (req, res) => { auth.setLogin(req.params.id, req.params.provider, null); res.json({ ok: true }); });

app.post('/api/me/password', async (req, res) => {
  const user: auth.User = res.locals.user;
  if (user.passwordHash && !(await auth.verifyPassword(String(req.body?.old ?? ''), user.passwordHash))) throw bad('Das bisherige Passwort stimmt nicht');
  await auth.setPassword(user.id, req.body?.password);
  signIn(req, res, user); // this browser stays signed in
});
// Access from outside (admins only).
app.get('/api/remote', (_req, res) => { res.json(remote.status()); });
app.post('/api/remote', async (req, res) => {
  if (req.body?.on === true) {
    // Never public without a login: there has to be an admin with a password.
    if (!auth.accounts().users.some(u => u.isAdmin)) throw bad('Lege zuerst einen Admin an');
    remote.start();
  } else await remote.stop();
  res.json(remote.status());
});

// Managing users and roles; access.ts lets only admins in here.
app.get('/api/users', (_req, res) => {
  const { users, roles, grants } = auth.accounts();
  res.json({ users: users.map(u => ({ id: u.id, name: u.name, isAdmin: u.isAdmin, logins: Object.keys(u.logins ?? {}), passkeys: u.passkeys?.length ?? 0, totp: !!u.totp })), roles, grants }); // never the hashes
});
app.post('/api/users', async (req, res) => {
  await auth.createUser(req.body?.name, req.body?.password, req.body?.isAdmin === true);
  res.json({ ok: true });
});
app.patch('/api/users/:id', (req, res) => { auth.setAdmin(req.params.id, req.body?.isAdmin === true); res.json({ ok: true }); });
app.post('/api/users/:id/password', async (req, res) => {
  await auth.setPassword(req.params.id, req.body?.password);
  if (req.params.id === res.locals.user.id) return signIn(req, res, res.locals.user); // keep the own browser signed in
  res.json({ ok: true });
});
app.delete('/api/users/:id', (req, res) => { auth.deleteUser(req.params.id); res.json({ ok: true }); });
app.post('/api/roles', (req, res) => { res.json(auth.saveRole(undefined, req.body?.name, req.body?.rights)); });
app.put('/api/roles/:id', (req, res) => { res.json(auth.saveRole(req.params.id, req.body?.name, req.body?.rights)); });
app.delete('/api/roles/:id', (req, res) => { auth.deleteRole(req.params.id); res.json({ ok: true }); });
app.put('/api/servers/:id/access', (req, res) => {
  const roleId = req.body?.roleId;
  auth.setGrant(String(req.body?.userId ?? ''), getServer(req.params.id).id, roleId ? String(roleId) : null);
  res.json({ ok: true });
});
app.post('/api/me/prefs', (req, res) => {
  const prefs = auth.getUser(res.locals.user.id).prefs;
  const { lang, calm } = req.body ?? {};
  if (lang === 'de' || lang === 'en') prefs.lang = lang;
  if (typeof calm === 'boolean') prefs.calm = calm;
  auth.saveAccounts();
  res.json({ ok: true });
});

const UA = { 'user-agent': 'mcserver-dashboard/1.0' };
const API = 'https://api.modrinth.com/v2';
const busy = new Map<string, string>(); // server id -> 'starting' | 'stopping' | 'backup'
const errors = new Map<string, string>(); // server id -> last background error, shown in the UI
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

const online = new Map<string, number>(); // players online per running server, refreshed in the background
async function view(w: Server) {
  const s = busy.get(w.id) ?? await status(w.id);
  const saved = backups.list(w.id);
  const progress = s === 'starting' ? await startProgress(w.id, busy.has(w.id)) : undefined;
  return { ...w, progress, lanIp: serverIp(w), status: s, online: s === 'running' ? online.get(w.id) : undefined, backups: saved.length, backupBytes: saved.reduce((sum, b) => sum + b.size, 0), error: errors.get(w.id) };
}

// For Docker's HEALTHCHECK: healthy only if the dashboard answers and can reach Docker.
app.get('/healthz', async (_req, res) => {
  try { await docker.ping(); res.send('ok'); } catch { res.status(503).send('docker unreachable'); }
});

const FULL = Object.fromEntries(AREAS.map(a => [a, 'write'])) as Rights;
/** A server as this user may see it. */
async function viewFor(user: auth.User, w: Server) {
  const v = { ...(await view(w)), rights: user.isAdmin ? FULL : rightsOf(user, w.id) };
  if (!can(user, w.id, 'settings', 'read')) v.settings = { ...v.settings, seed: '', properties: '' };
  return v;
}
app.get('/api/status', async (_req, res) => {
  const user: auth.User = res.locals.user;
  await playit.refreshAddresses(state.servers);
  res.json({
    eula: process.env.EULA?.toUpperCase() === 'TRUE',
    hostIp: process.env.HOST_IP || '',
    // The claim link lets whoever opens it take over the agent, so only admins get it.
    playit: { connected: !!playit.secret(), claim: user.isAdmin ? playit.claim : undefined },
    servers: await Promise.all(state.servers.filter(w => can(user, w.id, 'status', 'read')).map(w => viewFor(user, w))),
  });
});

// Minecraft versions the chosen software has a build for; `checked: false` = its API was down, Mojang's list instead.
app.get('/api/versions', async (req, res) => {
  const loader = isLoader(req.query.loader) ? req.query.loader : 'fabric';
  res.json(await versionsFor(loader, UA));
});

function applySettings(w: Server, b: any) {
  if (b.name !== undefined) w.name = str(b.name, 40) || w.name;
  if (b.version) w.version = str(b.version, 20);
  if (b.memory) {
    const gb = /^(\d{1,2})G$/.exec(b.memory)?.[1];
    if (!gb || +gb < 1 || +gb > 64) throw bad('RAM muss zwischen 1 und 64 GB liegen');
    w.memory = b.memory;
  }
  if ('backupKeep' in b) {
    const n = Number(b.backupKeep);
    if (b.backupKeep === '' || !Number.isInteger(n) || n < 0 || n > 1000) throw bad('Anzahl der Backups muss zwischen 0 und 1000 liegen');
    w.backupKeep = n;
  }
  // Empty = leave it to the dashboard (a new server already has an automatic one).
  if (b.port !== undefined && b.port !== '' && b.port !== null) w.port = checkPort(b.port, w.id);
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

app.post('/api/servers', async (req, res) => {
  // Bringing back a deleted server: it gets its old id, so its backups show up again.
  const restoreId = req.body.restore ? backups.orphans().find(o => o.id === req.body.restore)?.id : undefined;
  if (req.body.restore && !restoreId) throw bad('Backup nicht gefunden');
  const w: Server = {
    id: restoreId ?? randomBytes(3).toString('hex'), name: 'Neuer Server', version: '', memory: '3G', port: freePort(), ip: freeIp(),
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
  fs.mkdirSync(serverDir(w.id), { recursive: true });
  state.servers.push(w);
  save();
  let tunnelError: string | undefined;
  if (playit.secret()) await playit.createTunnel(w).catch(e => { tunnelError = e.message; });
  if (restoreId) track(w, 'backup', () => backups.restore(w, backups.list(w.id)[0].file));
  res.json({ server: await view(w), tunnelError });
});

app.patch('/api/servers/:id', async (req, res) => {
  const user: auth.User = res.locals.user;
  if (!patchNeeds(req.body, state.servers.find(x => x.id === req.params.id)?.backupKeep ?? backups.KEEP).every(a => can(user, req.params.id, a, 'write'))) throw denied();
  const w = getServer(req.params.id);
  const before = w.settings.whitelist;
  applySettings(w, req.body);
  save();
  // Whitelist can switch without a restart; the env var keeps it that way on the next start.
  if (w.settings.whitelist !== before && (await status(w.id)) === 'running') await rcon(w.id, `whitelist ${w.settings.whitelist ? 'on' : 'off'}`);
  res.json(await viewFor(user, w));
});

app.delete('/api/servers/:id', async (req, res) => {
  const w = getServer(req.params.id);
  const withBackups = req.query.backups === '1';
  // A running backup would write into the folder again.
  if (withBackups && busy.has(w.id)) throw bad(`Server ist gerade beschäftigt (${busy.get(w.id)})`);
  await removeServerContainer(w.id);
  await playit.deleteTunnel(w);
  fs.rmSync(serverDir(w.id), { recursive: true, force: true });
  state.servers = state.servers.filter(x => x !== w);
  save();
  auth.dropServer(w.id);
  if (withBackups) backups.removeAll(w.id); // otherwise they are kept on purpose
  res.json({ ok: true });
});

/** Runs a long action in the background and shows it as the server's status. */
function track(w: Server, label: string, fn: () => Promise<unknown>) {
  if (busy.has(w.id)) throw bad(`Server ist gerade beschäftigt (${busy.get(w.id)})`);
  busy.set(w.id, label);
  errors.delete(w.id);
  fn().catch(e => { console.error(`[${w.id}] ${label}:`, e); errors.set(w.id, e.message ?? String(e)); }).finally(() => busy.delete(w.id));
}

const stopAndBackup = async (w: Server) => {
  const wasRunning = (await status(w.id)) !== 'stopped';
  await stopServer(w.id);
  if (wasRunning) await backups.backup(w, false);
};

const POWER: Record<string, [string, (w: Server) => Promise<unknown>]> = {
  start: ['starting', w => startServer(w)],
  stop: ['stopping', w => stopAndBackup(w)],
  restart: ['starting', async w => { await stopAndBackup(w); await startServer(w); }],
};
app.post('/api/servers/:id/:action', (req, res, next) => {
  const p = POWER[req.params.action];
  if (!p) return next();
  const w = getServer(req.params.id);
  if (req.params.action !== 'stop' && process.env.EULA?.toUpperCase() !== 'TRUE') throw bad('Minecraft-EULA nicht akzeptiert. Führe das install-Skript erneut aus.');
  track(w, p[0], () => p[1](w));
  res.json({ ok: true });
});

const stopAll = () => Promise.all(state.servers.map(w => stopAndBackup(w).catch(e => console.error(e))));
app.post('/api/stop-all', async (_req, res) => {
  await stopAll();
  res.json({ ok: true });
});

// Stopping the dashboard container stops every server (with backup) and the playit agent too.
// compose gives us stop_grace_period for this; ensureAgent starts the agent again on the next start.
if (process.argv[1] === import.meta.filename) process.once('SIGTERM', async () => {
  console.log('Dashboard wird beendet, stoppe alle Server ...');
  await stopAll();
  await docker.getContainer(playit.AGENT).stop().catch(() => {});
  await remote.stop(false); // comes back on the next start
  process.exit(0);
});

const requireRunning = async (w: Server) => {
  if ((await status(w.id)) === 'stopped') throw bad('Server läuft nicht');
};

app.post('/api/servers/:id/command', async (req, res) => {
  const w = getServer(req.params.id);
  await requireRunning(w);
  res.json({ output: await rcon(w.id, str(req.body.command, 500).trim().replace(/^\//, '')) });
});

const readJson = (file: string) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; } };
/** Names of players online, from rcon "There are 2 of a max of 20 players online: A, B". */
const onlineNames = async (w: Server) => (await rcon(w.id, 'list').catch(() => '')).split(':')[1]?.split(',').map(s => s.trim()).filter(Boolean) ?? [];

app.get('/api/servers/:id/players', async (req, res) => {
  const w = getServer(req.params.id);
  res.json({
    online: (await status(w.id)) === 'running' ? await onlineNames(w) : [],
    whitelist: readJson(`${serverDir(w.id)}/whitelist.json`).map((p: any) => p.name),
    ops: readJson(`${serverDir(w.id)}/ops.json`).map((p: any) => p.name),
    banned: readJson(`${serverDir(w.id)}/banned-players.json`).map((p: any) => p.name),
  });
});

app.post('/api/servers/:id/players', async (req, res) => {
  const w = getServer(req.params.id);
  const { action, name, reason } = req.body;
  const command = playerCommand(action, name, reason);
  await requireRunning(w);
  const output = await rcon(w.id, command);
  if (refused(output)) throw bad(`Minecraft meldet: ${output}`);
  res.json({ output });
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

app.post('/api/servers/:id/mods', async (req, res) => {
  const w = getServer(req.params.id);
  const mod = { slug: str(req.body.slug, 80), title: str(req.body.title, 80), clientToo: !!req.body.clientToo };
  if (!/^[\w.-]+$/.test(mod.slug)) throw bad('Ungültiger Mod');
  const type = req.body.type;
  const extra = ['shader', 'resourcepack', 'datapack'].includes(type);
  const list: { slug: string }[] = extra ? (w.extras ??= []) : req.body.clientOnly ? w.clientMods : w.mods;
  if (!list.some(m => m.slug === mod.slug)) list.push(extra ? { slug: mod.slug, title: mod.title, type } : mod);
  save();
  res.json(await view(w));
});

app.delete('/api/servers/:id/mods/:slug', async (req, res) => {
  const w = getServer(req.params.id);
  w.mods = w.mods.filter(m => m.slug !== req.params.slug);
  w.clientMods = w.clientMods.filter(m => m.slug !== req.params.slug);
  w.extras = w.extras?.filter(m => m.slug !== req.params.slug);
  save();
  res.json(await view(w));
});

const upload = express.raw({ type: '*/*', limit: '500mb' });
app.post('/api/servers/:id/jars', upload, async (req, res) => {
  const w = getServer(req.params.id);
  const name = path.basename(str(req.query.name, 120));
  if (!/^[\w.+-]+\.jar$/.test(name)) throw bad('Nur .jar-Dateien (Name ohne Leerzeichen)');
  fs.mkdirSync(`${serverDir(w.id)}/uploads`, { recursive: true });
  fs.writeFileSync(`${serverDir(w.id)}/uploads/${name}`, req.body);
  if (!w.jars.includes(name)) w.jars.push(name);
  save();
  res.json(await view(w));
});

app.delete('/api/servers/:id/jars/:name', async (req, res) => {
  const w = getServer(req.params.id);
  const name = path.basename(req.params.name);
  w.jars = w.jars.filter(j => j !== name);
  fs.rmSync(`${serverDir(w.id)}/uploads/${name}`, { force: true });
  save();
  res.json(await view(w));
});

// What doesn't fit the server's Minecraft version stops the server start and the friends export, so it's caught up front.
app.get('/api/servers/:id/check', async (req, res) => {
  const w = getServer(req.params.id);
  res.json({ incompatible: w.version && !w.modpack ? await check(w, w.mods, w.clientMods, w.extras ?? []) : [] });
});

// Server mods and datapacks are checked the way itzg loads them, the rest the way the friends export does.
type Listed = { slug: string; title: string; type?: string };
const check = async (w: Server, mods: Listed[], clientMods: Listed[], extras: Listed[], refs?: Map<string, { id: string; sha1: string }>) =>
  (await Promise.all([
    incompatible([...mods, ...extras.filter(e => e.type === 'datapack')], w.version, modrinth, true, refs, LOADERS[loaderOf(w)].modrinth),
    incompatible([...clientMods, ...extras.filter(e => e.type !== 'datapack')], w.version, modrinth, false, refs, [clientLoader(loaderOf(w))]),
  ])).flat();

// A .mrpack is unpacked in two steps: checkPack says what doesn't fit the server's version,
// then /packs/apply adds the rest. Each mod, shader and resource pack goes into its own list.
const pending = new Map<string, { server: string; apply: () => Promise<unknown> }>();
async function checkPack(w: Server, file: Buffer, slug?: string) {
  const l = LOADERS[loaderOf(w)];
  if (l.kind !== 'mods') throw bad(`Modpacks gibt es nur für Fabric, Forge und NeoForge, nicht für ${l.name}`);
  let zip: ReturnType<typeof unzip>, index: any;
  try { zip = unzip(file); index = JSON.parse(zip.get('modrinth.index.json')!().toString()); } catch { throw bad('Keine gültige .mrpack-Datei'); }
  const p = await sortPack(index, modrinth);
  const notOk = w.version ? await check(w, p.mods, p.clientMods, p.extras, p.refs) : [];
  const skip = new Set(notOk.map(i => i.slug));
  const fit = <T extends { slug: string }>(l: T[]) => l.filter(i => !skip.has(i.slug));
  const token = randomBytes(8).toString('hex');
  pending.set(token, { server: w.id, apply: () => importPack(w, zip, index, { ...p, mods: fit(p.mods), clientMods: fit(p.clientMods), extras: fit(p.extras) }, slug) });
  setTimeout(() => pending.delete(token), 15 * 60_000);
  return { token, name: str(index.name, 80) || 'Modpack', incompatible: notOk };
}

app.post('/api/servers/:id/packs/apply', async (req, res) => {
  const p = pending.get(str(req.body.token, 20));
  if (!p || p.server !== req.params.id) throw bad('Abgelaufen. Füge das Modpack bitte noch einmal hinzu.');
  pending.delete(str(req.body.token, 20));
  res.json(await p.apply());
});

// The pack remembers what it added, so removing it takes exactly that out again.
async function importPack(w: Server, zip: ReturnType<typeof unzip>, index: any, p: Awaited<ReturnType<typeof sortPack>>, slug?: string) {
  const added = { slugs: [] as string[], jars: [] as string[], uses: [] as string[], usesJars: [] as string[] };
  const all = [...w.mods, ...w.clientMods, ...(w.extras ??= [])];
  // Only what the server doesn't have in any list yet counts as added by this pack.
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
  fs.mkdirSync(`${serverDir(w.id)}/uploads`, { recursive: true });
  const saveJar = (name: string, data: Buffer) => {
    if (!/^[\w.+-]+\.jar$/.test(name)) return p.skipped.push(name);
    added.usesJars.push(name);
    if (w.jars.includes(name)) return;
    fs.writeFileSync(`${serverDir(w.id)}/uploads/${name}`, data);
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
  return { server: await view(w), skipped: p.skipped, mc };
}

app.post('/api/servers/:id/mrpack', upload, async (req, res) => {
  res.json(await checkPack(getServer(req.params.id), req.body));
});

// Modrinth modpack: the newest .mrpack for the server's version (newest at all only if the server has none), unpacked the same way.
app.post('/api/servers/:id/modpacks', async (req, res) => {
  const w = getServer(req.params.id);
  const slug = str(req.body.slug, 80);
  if (!/^[\w.-]+$/.test(slug)) throw bad('Ungültiges Modpack');
  if (w.packs?.some(p => p.slug === slug)) throw bad('Dieses Modpack ist schon drin');
  const l = LOADERS[loaderOf(w)];
  if (l.kind !== 'mods') throw bad(`Modpacks gibt es nur für Fabric, Forge und NeoForge, nicht für ${l.name}`);
  const all: any[] = await modrinth(`${API}/project/${slug}/version?loaders=${encodeURIComponent(JSON.stringify(l.modrinth))}`);
  const v = w.version ? all.find(x => x.game_versions.includes(w.version)) : all[0];
  const f = v?.files.find((x: any) => x.primary) ?? v?.files[0];
  if (!f) throw bad(w.version ? `Keine ${l.name}-Version von diesem Modpack für Minecraft ${w.version} gefunden` : `Keine ${l.name}-Version von diesem Modpack gefunden`);
  const r = await fetch(f.url, { headers: UA });
  if (!r.ok) throw bad(`Modrinth antwortet mit ${r.status}`);
  res.json(await checkPack(w, Buffer.from(await r.arrayBuffer()), slug));
});

app.delete('/api/servers/:id/packs/:date', async (req, res) => {
  const w = getServer(req.params.id);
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
  for (const j of jars) fs.rmSync(`${serverDir(w.id)}/uploads/${j}`, { force: true });
  w.jars = w.jars.filter(j => !jars.includes(j));
  save();
  res.json(await view(w));
});

// Modpack for friends: the uploaded pack itself, or one built from the mods they need.
app.get('/api/servers/:id/friends.mrpack', async (req, res) => {
  const w = getServer(req.params.id);
  const modsOnly = req.query.only === 'mods';
  const file = `${w.name.replace(/[^\w-]+/g, '_') || w.id}${modsOnly ? '-mods' : ''}.mrpack`;
  if (w.modpack === '/data/modpack.mrpack') return res.attachment(file).sendFile(`${serverDir(w.id)}/modpack.mrpack`);
  if (w.modpack) throw bad('Freunde installieren dasselbe Modpack von Modrinth');
  const index = await buildIndex(w, modrinth, modsOnly).catch(e => { throw e.status ? e : bad(e.message); });
  res.attachment(file).type('application/x-modrinth-modpack+zip');
  const json = Buffer.from(JSON.stringify(index, null, 2));
  const own = modsOnly ? [] : packfiles.overrides(w, serverDir(w.id));
  if (!own.length) return res.send(zipOne('modrinth.index.json', json));
  await pipeline(Readable.from(files.zipChunks([{ name: 'modrinth.index.json', data: json }, ...own])), res).catch(e => console.error(`[${w.id}] export:`, e.message));
});

// ---- Server software ----
// Backup first, then park what doesn't fit and move folders (loaders.ts switchLoader). The answer comes right away,
// the work runs in the background like a stop; if the backup fails nothing is switched.
app.post('/api/servers/:id/loader', async (req, res) => {
  const w = getServer(req.params.id);
  const to = req.body.loader;
  if (!isLoader(to)) throw bad('Unbekannte Server-Software');
    if (w.modpack) throw bad('Bei einem Modpack-Server legt das Modpack die Software fest');
  if ((await status(w.id)) !== 'stopped' || busy.has(w.id)) throw bad('Server zuerst stoppen');
  const version = str(req.body.version || w.version, 20);
  const from = loaderOf(w);
  if (to === from && version === w.version) throw bad(`Der Server läuft schon mit ${LOADERS[to].name}`);
  if (!(await versionsFor(to, UA)).versions.includes(version)) throw bad(`${LOADERS[to].name} gibt es nicht für Minecraft ${version}`);
  // Same software, other version: everything stays listed, what doesn't fit is only reported.
  if (to === from) {
    const notOk = await check({ ...w, version }, w.mods, w.clientMods, w.extras ?? []).catch(() => []); // Modrinth down: don't block
    track(w, 'backup', async () => {
      await backups.backup(w, false);
      w.version = version;
      save();
    });
    return res.json({ parked: [], restored: [], incompatible: notOk });
  }
  // Server mods that also run on the new software stay (e.g. Paper -> Purpur keeps all plugins).
  const target = LOADERS[to].modrinth;
  const notOk = target.length ? new Set((await incompatible(w.mods, version, modrinth, true, undefined, target)).map(i => i.slug)) : null;
  const stay = new Set(w.mods.filter(m => notOk && !notOk.has(m.slug)).map(m => m.slug));
  const preview = switchLoader(structuredClone(w), to, version, stay); // what parks and comes back, for the toast
  track(w, 'backup', async () => {
    await backups.backup(w, false);
    moveFiles(serverDir(w.id), from, to);
    switchLoader(w, to, version, stay);
    save();
  });
  res.json(preview);
});

// ---- Backups ----
app.get('/api/orphan-backups', (_req, res) => { res.json(backups.orphans()); });
app.get('/api/servers/:id/backups', (req, res) => { res.json(backups.list(getServer(req.params.id).id)); });

app.post('/api/servers/:id/backups', async (req, res) => {
  const w = getServer(req.params.id);
  const running = (await status(w.id)) === 'running';
  track(w, 'backup', () => backups.backup(w, running));
  res.json({ ok: true });
});

// Deletes the backups beyond the server's limit now instead of at the next backup.
app.post('/api/servers/:id/backups/prune', async (req, res) => {
  const w = getServer(req.params.id);
  if (busy.has(w.id)) throw bad(`Server ist gerade beschäftigt (${busy.get(w.id)})`);
  backups.prune(w);
  res.json({ ok: true });
});

app.post('/api/servers/:id/backups/:file/restore', async (req, res) => {
  const w = getServer(req.params.id);
  if ((await status(w.id)) !== 'stopped' || busy.has(w.id)) throw bad('Server zuerst stoppen');
  backups.checkFile(req.params.file);
  // Safety copy of the current state first, so a wrong restore can be undone.
  track(w, 'backup', async () => { await backups.backup(w, false, false); await backups.restore(w, req.params.file); backups.prune(w); });
  res.json({ ok: true });
});

app.delete('/api/servers/:id/backups/:file', (req, res) => {
  backups.remove(getServer(req.params.id), req.params.file);
  res.json({ ok: true });
});

// ---- Logs: Minecraft's own files, readable while the server is stopped too ----
app.get('/api/servers/:id/logs', (req, res) => { res.json(logs.list(`${serverDir(getServer(req.params.id).id)}/logs`)); });

app.get('/api/servers/:id/logs/:file', (req, res) => {
  const dir = `${serverDir(getServer(req.params.id).id)}/logs`;
  if (req.query.download) return res.download(`${dir}/${logs.checkName(req.params.file)}`);
  const log = logs.read(dir, req.params.file, Number(req.query.from) || 0);
  res.json({ ...log, text: quiet(log.text) });
});

// ---- Own data, resource and shader packs ----
app.post('/api/servers/:id/packfiles', upload, async (req, res) => {
  const w = getServer(req.params.id);
  const root = writable(w.id);
  packfiles.add(w, root, String(req.query.name ?? ''), Buffer.from(req.body?.length ? req.body : ''), str(req.query.type, 20) || undefined);
  save();
  res.json(await view(w));
});
app.delete('/api/servers/:id/packfiles/:type/:name', async (req, res) => {
  const w = getServer(req.params.id);
  packfiles.remove(w, writable(w.id), req.params.type, req.params.name);
  save();
  res.json(await view(w));
});

// ---- Files: the explorer of the server's folder. Paths come as ?path= or in the body, relative to that folder. ----
const rootOf = (w: Server) => { const dir = serverDir(w.id); fs.mkdirSync(dir, { recursive: true }); return dir; };
/** For anything that changes files: not while a backup, restore or software switch works on them. */
const writable = (id: string) => {
  const w = getServer(id);
  if (busy.has(w.id)) throw bad(`Server ist gerade beschäftigt (${busy.get(w.id)})`);
  return rootOf(w);
};
const paths = (v: unknown) => [v ?? []].flat().map(p => str(p, 1000)).slice(0, 5000);
const at = (v: unknown) => str(v, 1000);

app.get('/api/servers/:id/files', (req, res) => { res.json(files.list(rootOf(getServer(req.params.id)), at(req.query.path))); });
app.get('/api/servers/:id/files/content', (req, res) => { res.json({ text: files.readText(rootOf(getServer(req.params.id)), at(req.query.path)) }); });
app.put('/api/servers/:id/files/content', express.raw({ type: '*/*', limit: files.MAX_EDIT }), (req, res) => {
  files.write(writable(req.params.id), at(req.query.path), Buffer.from(req.body?.length ? req.body : ''));
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/upload', upload, (req, res) => {
  files.write(writable(req.params.id), at(req.query.path), Buffer.from(req.body?.length ? req.body : ''));
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/new', (req, res) => {
  files.create(writable(req.params.id), at(req.body.path), at(req.body.name), !!req.body.dir);
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/rename', (req, res) => {
  files.rename(writable(req.params.id), at(req.body.path), at(req.body.name));
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/delete', (req, res) => {
  files.remove(writable(req.params.id), paths(req.body.paths));
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/unzip', (req, res) => {
  files.extract(writable(req.params.id), at(req.body.path));
  res.json({ ok: true });
});
app.post('/api/servers/:id/files/zip', async (req, res) => {
  const root = writable(req.params.id);
  const dir = at(req.body.path), name = at(req.body.name).replace(/(\.zip)?$/i, '.zip');
  files.create(root, dir, name, false); // claims the name, so nothing is overwritten
  const target = files.safe(root, path.join(dir, name));
  try { await pipeline(Readable.from(files.zip(root, paths(req.body.paths))), fs.createWriteStream(target)); }
  catch (e) { fs.rmSync(target, { force: true }); throw e; }
  res.json({ ok: true });
});
app.get('/api/servers/:id/files/download', async (req, res) => {
  const w = getServer(req.params.id);
  const root = rootOf(w), list = paths(req.query.path);
  const one = files.single(root, list);
  if (one) return res.download(one, { dotfiles: 'allow' });
  const chunks = files.zip(root, list);
  res.attachment(`${(list.length === 1 && list[0].split('/').pop()) || w.name.replace(/[^\w-]+/g, '_') || w.id}.zip`);
  // A cancelled download ends the pipeline; there is nothing left to answer then.
  await pipeline(Readable.from(chunks), res).catch(e => console.error(`[${w.id}] download:`, e.message));
});

// ---- playit ----
app.post('/api/playit/claim', (_req, res) => { res.json(playit.startClaim()); });

app.post('/api/servers/:id/tunnel', async (req, res) => {
  const w = getServer(req.params.id);
  if (!playit.secret()) throw bad('playit.gg ist noch nicht verbunden');
  await playit.createTunnel(w);
  res.json(await view(w));
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (!err.status) console.error(err);
  res.status(err.status ?? 500).json({ error: err.message ?? String(err) });
});

export { app };

function start() {
  // ---- Live console over WebSocket: /ws/console/<id> ----
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, verifyClient: ({ req }: { req: http.IncomingMessage }) => allowed(req.headers, remote.publicHost()) && !!auth.sessionUser(req.headers.cookie) });
  // Open consoles, closed as soon as their user loses the right (role changed, signed out, session over).
  const watching = new Map<{ close(): void }, { id: string; cookie?: string }>();
  const maySee = (id: string, cookie?: string) => {
    const user = auth.sessionUser(cookie);
    return !!user && can(user, id, 'console', 'read');
  };
  const recheck = () => { for (const [ws, c] of watching) if (!maySee(c.id, c.cookie)) ws.close(); };
  auth.onChange.push(recheck);
  setInterval(recheck, 10_000); // expiry, and changes made by the reset command
  wss.on('connection', async (ws, req) => {
    const id = req.url?.match(/^\/ws\/console\/(\w+)$/)?.[1];
    if (!id || !state.servers.some(w => w.id === id) || !maySee(id, req.headers.cookie)) return ws.close();
    watching.set(ws, { id, cookie: req.headers.cookie });
    ws.on('close', () => watching.delete(ws));
    try {
      const stream: any = await docker.getContainer(cname(id)).logs({ follow: true, stdout: true, stderr: true, tail: 300 });
      const push = quietStream(t => ws.send(t));
      stream.on('data', (d: Buffer) => push(d.toString()));
      stream.on('end', () => ws.close());
      ws.on('close', () => stream.destroy());
    } catch {
      ws.send('Server läuft nicht.\n');
      ws.close();
    }
  });

  // Player counts for the overview cards; an exec per server, so not on every 3 s poll.
  setInterval(async () => {
    for (const w of state.servers) {
      if ((await status(w.id)) === 'running') online.set(w.id, await onlineCount(w.id).catch(() => 0));
      else online.delete(w.id);
    }
  }, 10_000);

  // Backup running servers every 6 hours.
  setInterval(async () => {
    for (const w of state.servers) {
      if (busy.has(w.id) || Date.now() - (w.lastBackup ?? 0) < 6 * 3600_000) continue;
      if ((await status(w.id)) === 'running') track(w, 'backup', () => backups.backup(w, true));
    }
  }, 10 * 60_000);

  playit.ensureAgent().catch(e => console.error('playit agent:', e.message));
  // A tunnel left over from the previous run points into a container that is gone.
  if (remote.wanted() && auth.accounts().users.some(u => u.isAdmin)) remote.start();
  setInterval(() => remote.watch().catch(e => console.error('tunnel:', e.message)), 10_000);
  for (const w of state.servers) ensureServerNetwork(w).catch(e => console.error(`[${w.id}] network:`, e.message));
  server.listen(8080, () => console.log('Dashboard läuft auf http://localhost:8080'));
}
if (process.argv[1] === import.meta.filename) start();
