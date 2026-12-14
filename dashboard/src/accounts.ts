// Users and their sessions, in /data/accounts.json. Read again when the file changes, so the
// password reset command works while the dashboard runs.
import fs from 'node:fs';
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DATA } from './store.ts';
import { cleanRights, starterRoles, type Grant, type Role } from './roles.ts';

const FILE = `${DATA}/accounts.json`;
export const SESSION_DAYS = 30;
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export type Prefs = { lang?: 'de' | 'en'; calm?: boolean };
export type User = { id: string; name: string; passwordHash: string; isAdmin: boolean; prefs: Prefs; logins?: Record<string, string>; passkeys?: Passkey[]; totp?: string; totpStep?: number; recovery?: string[] };
export type Passkey = { id: string; publicKey: string; rpId: string; created: number; name?: string };
/** Lets whoever has the link create an account with one role on one server; never an admin. */
export type Invite = { id: string; hash: string; serverId: string; roleId: string; usesLeft: number; expires: number };
type Session = { hash: string; userId: string; expires: number };
export type Accounts = { users: User[]; sessions: Session[]; roles: Role[]; grants: Grant[]; invites: Invite[] };
/** Called after every change, e.g. to cut consoles of people who just lost the right. */
export const onChange: (() => void)[] = [];

let cache: Accounts | undefined, readAt = 0;
export function accounts(): Accounts {
  const at = fs.existsSync(FILE) ? fs.statSync(FILE).mtimeMs : 0;
  if (!cache || at !== readAt) {
    cache = { users: [], sessions: [], roles: starterRoles(), grants: [], invites: [], ...(at ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}) } as Accounts;
    readAt = at;
  }
  return cache;
}
export function saveAccounts() {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(accounts(), null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.tmp`, FILE);
  readAt = fs.statSync(FILE).mtimeMs;
  for (const f of onChange) f();
}

const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

export async function hashPassword(password: string, salt = randomBytes(16)) {
  return `scrypt$${salt.toString('hex')}$${(await derive(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split('$');
  const given = await derive(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(given, Buffer.from(hash, 'hex'));
}

export function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw bad('Das Passwort braucht mindestens 8 Zeichen');
  return password;
}
const byName = (name: string) => accounts().users.find(u => u.name.toLowerCase() === name.toLowerCase());
export const getUser = (id: string) => {
  const user = accounts().users.find(u => u.id === id);
  if (!user) throw bad('Nutzer nicht gefunden', 404);
  return user;
};

export function checkName(name: unknown) {
  const clean = String(name ?? '').trim();
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(clean)) throw bad('Der Name braucht 2 bis 32 Zeichen: Buchstaben, Ziffern, Punkt, Bindestrich');
  if (byName(clean)) throw bad('Diesen Namen gibt es schon');
  return clean;
}
/** With `login` (an account at Google, Steam, …) the user starts without a password. */
export async function createUser(name: unknown, password: unknown, isAdmin: boolean, login?: { provider: string; sub: string }) {
  checkName(name);
  const passwordHash = login ? '' : await hashPassword(checkPassword(password));
  const clean = checkName(name); // again after the await, so two requests can't both pass
  if (login && userByLogin(login.provider, login.sub)) throw bad('Dieses Konto ist schon verknüpft');
  const user: User = { id: randomBytes(4).toString('hex'), name: clean, passwordHash, isAdmin, prefs: {}, ...(login && { logins: { [login.provider]: login.sub } }) };
  accounts().users.push(user);
  saveAccounts();
  return user;
}

/** Sets the password and signs the user out everywhere. */
export async function setPassword(id: string, password: unknown) {
  const passwordHash = await hashPassword(checkPassword(password));
  getUser(id).passwordHash = passwordHash;
  dropSessions(id);
}

// ---- managing users, roles and who has which role where ----
const keepOneAdmin = (user: User) => {
  if (user.isAdmin && accounts().users.filter(u => u.isAdmin).length === 1) throw bad('Der letzte Admin muss bleiben');
};
export function setAdmin(id: string, isAdmin: boolean) {
  const user = getUser(id);
  if (!isAdmin) keepOneAdmin(user);
  user.isAdmin = isAdmin;
  saveAccounts();
}
export function deleteUser(id: string) {
  keepOneAdmin(getUser(id));
  const a = accounts();
  a.users = a.users.filter(u => u.id !== id);
  a.sessions = a.sessions.filter(s => s.userId !== id);
  a.grants = a.grants.filter(g => g.userId !== id);
  saveAccounts();
}

const getRole = (id: string) => {
  const role = accounts().roles.find(r => r.id === id);
  if (!role) throw bad('Rolle nicht gefunden', 404);
  return role;
};
/** Creates a role (no id) or changes one. */
export function saveRole(id: string | undefined, name: unknown, rights: unknown) {
  const clean = String(name ?? '').trim().slice(0, 40);
  if (!clean) throw bad('Die Rolle braucht einen Namen');
  if (accounts().roles.some(r => r.id !== id && r.name.toLowerCase() === clean.toLowerCase())) throw bad('Diesen Namen gibt es schon');
  const role = id ? getRole(id) : { id: randomBytes(4).toString('hex'), name: clean, rights: {} };
  role.name = clean;
  role.rights = cleanRights(rights);
  if (!id) accounts().roles.push(role);
  saveAccounts();
  return role;
}
export function deleteRole(id: string) {
  getRole(id);
  const a = accounts();
  a.roles = a.roles.filter(r => r.id !== id);
  a.grants = a.grants.filter(g => g.roleId !== id);
  a.invites = a.invites.filter(i => i.roleId !== id);
  saveAccounts();
}

/** One role per user and server; no role takes the access away. */
export function setGrant(userId: string, serverId: string, roleId: string | null) {
  getUser(userId);
  if (roleId) getRole(roleId);
  const a = accounts();
  a.grants = a.grants.filter(g => g.userId !== userId || g.serverId !== serverId);
  if (roleId) a.grants.push({ userId, serverId, roleId });
  saveAccounts();
}
export function dropServer(serverId: string) {
  accounts().grants = accounts().grants.filter(g => g.serverId !== serverId);
  accounts().invites = accounts().invites.filter(i => i.serverId !== serverId);
  saveAccounts();
}

/** Links (or with null: unlinks) an account at Google, GitHub, …; one belongs to one user only. */
export function setLogin(userId: string, provider: string, sub: string | null, name = provider) {
  const user = getUser(userId);
  if (sub && userByLogin(provider, sub) && userByLogin(provider, sub) !== user) throw bad(`Dieses ${name}-Konto gehört schon zu einem anderen Nutzer`);
  const { [provider]: _old, ...rest } = user.logins ?? {};
  if (!sub && !Object.keys(rest).length && !user.passkeys?.length) keepAWayIn(user);
  user.logins = sub ? { ...rest, [provider]: sub } : rest;
  saveAccounts();
}
export const userByLogin = (provider: string, sub: string) => accounts().users.find(u => u.logins?.[provider] === sub);

const keepAWayIn = (user: User) => {
  if (!user.passwordHash) throw bad('Das ist die einzige Anmeldung. Vorher muss ein Passwort her.');
};
export function addPasskey(userId: string, key: Passkey) {
  const user = getUser(userId);
  if (accounts().users.some(u => u.passkeys?.some(k => k.id === key.id))) throw bad('Diesen Passkey gibt es schon');
  user.passkeys = [...user.passkeys ?? [], key];
  saveAccounts();
}
const ownPasskey = (user: User, id: string) => {
  const key = user.passkeys?.find(k => k.id === id);
  if (!key) throw bad('Diesen Passkey gibt es nicht', 404);
  return key;
};
export const passkeyName = (name: unknown) => String(name ?? '').trim().slice(0, 40);
export function renamePasskey(userId: string, id: string, name: unknown) {
  ownPasskey(getUser(userId), id).name = passkeyName(name);
  saveAccounts();
}
export function dropPasskey(userId: string, id: string) {
  const user = getUser(userId), key = ownPasskey(user, id);
  if (user.passkeys!.length === 1 && !Object.keys(user.logins ?? {}).length) keepAWayIn(user);
  user.passkeys = user.passkeys!.filter(k => k !== key);
  saveAccounts();
}
export function dropPasskeys(userId: string) {
  const user = getUser(userId);
  if (!Object.keys(user.logins ?? {}).length) keepAWayIn(user);
  delete user.passkeys;
  saveAccounts();
}

// ---- second factor: a code from an authenticator app (TOTP, RFC 6238: SHA-1, 30 s, 6 digits) ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newTotpSecret = () => [...randomBytes(32)].map(b => B32[b & 31]).join(''); // 160 bits
const fromBase32 = (s: string) => Buffer.from([...s].map(c => B32.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g)!.map(b => parseInt(b, 2)));
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** The 30 s step the code belongs to; one step either side, for clocks that are a little off. */
function totpStep(secret: string, code: unknown, now: number) {
  const given = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return;
  const at = Math.floor(now / 30_000);
  return [at - 1, at, at + 1].find(s => timingSafeEqual(Buffer.from(totpCode(secret, s)), Buffer.from(given)));
}
const wrongCode = () => bad('Der Code stimmt nicht');
/** Recovery codes for a lost phone: 10 of them, 50 random bits each, stored only as hashes. */
const newRecoveryCodes = () => Array.from({ length: 10 }, () => [...randomBytes(10)].map(b => B32[b & 31]).join('').replace(/^(.{5})/, '$1-'));
const recoveryHash = (code: unknown) => sha(String(code ?? '').toUpperCase().replace(/[\s-]/g, ''));
/** Turns the second factor on, once a code shows the app has the key; returns the recovery codes, shown only this once. */
export function enableTotp(userId: string, secret: unknown, code: unknown, now = Date.now()) {
  if (typeof secret !== 'string' || !/^[A-Z2-7]{32}$/.test(secret)) throw wrongCode();
  const user = getUser(userId), step = totpStep(secret, code, now);
  if (step === undefined) throw wrongCode();
  const codes = newRecoveryCodes();
  Object.assign(user, { totp: secret, totpStep: step, recovery: codes.map(recoveryHash) });
  saveAccounts();
  return codes;
}
/** Each code works once, so one seen over someone's shoulder is already spent. A recovery code also works, once. */
export function useTotp(userId: string, code: unknown, now = Date.now()) {
  const user = getUser(userId);
  const left = user.recovery?.indexOf(recoveryHash(code)) ?? -1;
  if (left >= 0) {
    user.recovery!.splice(left, 1);
    saveAccounts();
    return;
  }
  const step = user.totp ? totpStep(user.totp, code, now) : undefined;
  if (step === undefined || step <= (user.totpStep ?? -1)) throw wrongCode();
  user.totpStep = step;
  saveAccounts();
}
export function dropTotp(userId: string) {
  const user = getUser(userId);
  delete user.totp;
  delete user.totpStep;
  delete user.recovery;
  saveAccounts();
}

// ---- invite links ----
const gone = () => bad('Dieser Einladungslink ist ungültig oder abgelaufen', 410);
export function createInvite(serverId: string, roleId: string, uses: unknown, days: unknown, now = Date.now()) {
  getRole(roleId);
  const n = Number(uses), d = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 100 || !Number.isInteger(d) || d < 1 || d > 365) throw bad('Ein Link geht 1 bis 100 Mal und 1 bis 365 Tage');
  const token = randomBytes(24).toString('base64url');
  const a = accounts();
  a.invites = a.invites.filter(i => i.expires > now && i.usesLeft > 0);
  a.invites.push({ id: randomBytes(4).toString('hex'), hash: sha(token), serverId, roleId, usesLeft: n, expires: now + d * 86400_000 });
  saveAccounts();
  return token;
}
export function findInvite(token: unknown, now = Date.now()) {
  const hash = sha(String(token ?? ''));
  const invite = accounts().invites.find(i => i.hash === hash && i.usesLeft > 0 && i.expires > now);
  if (!invite) throw gone();
  return invite;
}
export function dropInvite(id: string) {
  accounts().invites = accounts().invites.filter(i => i.id !== id);
  saveAccounts();
}
/** Creates the account an invite link stands for. */
export async function register(token: unknown, name: unknown, password: unknown, login?: { provider: string; sub: string }) {
  checkName(name);
  const invite = findInvite(token);
  invite.usesLeft--; // before the first await, so parallel requests can't share the last use
  try {
    const user = await createUser(name, password, false, login);
    setGrant(user.id, invite.serverId, invite.roleId);
    return user;
  } catch (e) {
    const current = accounts().invites.find(i => i.id === invite.id); // the file may have been read again
    if (current) current.usesLeft++;
    saveAccounts();
    throw e;
  }
}

// ---- sessions ----
const sha = (token: string) => createHash('sha256').update(token).digest('hex');

export function newSession(userId: string, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  const a = accounts();
  a.sessions = a.sessions.filter(s => s.expires > now);
  a.sessions.push({ hash: sha(token), userId, expires: now + SESSION_DAYS * 86400_000 });
  saveAccounts();
  return token;
}
export const tokenOf = (cookie = '') => /(?:^|;\s*)session=([\w-]+)/.exec(cookie)?.[1];
export function sessionUser(cookie: string | undefined, now = Date.now()): User | undefined {
  const token = tokenOf(cookie);
  if (!token) return;
  const hash = sha(token);
  const session = accounts().sessions.find(s => s.hash === hash && s.expires > now);
  return session && accounts().users.find(u => u.id === session.userId);
}
export function endSession(cookie: string | undefined) {
  const token = tokenOf(cookie);
  if (!token) return;
  const hash = sha(token);
  accounts().sessions = accounts().sessions.filter(s => s.hash !== hash);
  saveAccounts();
}
export function dropSessions(userId: string) {
  accounts().sessions = accounts().sessions.filter(s => s.userId !== userId);
  saveAccounts();
}

// ---- login with a growing delay ----
// Counted per user name, not per address: behind a tunnel everyone comes from the same one. The wait
// stays short, so nobody can lock another user out for good.
const failures = new Map<string, { count: number; until: number }>();
// Each check costs real CPU time; from outside nobody should be able to pile them up.
let checking = 0;
const DUMMY = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;

/** 'code' = the password was right, the code from the app is still missing. */
export async function login(name: unknown, password: unknown, code?: unknown, now = Date.now()): Promise<User | 'code'> {
  const key = String(name ?? '').trim().toLowerCase().slice(0, 64);
  const f = failures.get(key);
  if (f && f.until > now) throw bad(`Zu viele Versuche, warte ${Math.ceil((f.until - now) / 1000)} Sekunden`, 429);
  // Counted before the slow check, so parallel guesses don't all get through.
  const count = (f?.count ?? 0) + 1;
  if (failures.size > 1000) failures.clear();
  failures.set(key, { count, until: count < 5 ? 0 : now + Math.min(60, 2 ** (count - 4)) * 1000 });
  const user = byName(key);
  if (checking >= 8) throw bad('Gerade zu viele Anmeldungen, versuch es gleich nochmal', 429);
  checking++;
  // An unknown name costs the same time as a wrong password.
  const ok = await verifyPassword(String(password ?? '').slice(0, 200), user?.passwordHash || DUMMY).finally(() => checking--);
  if (!user || !ok) throw bad('Name oder Passwort falsch', 401);
  if (user.totp) {
    if (code === undefined || code === '') {
      if (f) failures.set(key, f); else failures.delete(key); // asking for the code is no failed attempt
      return 'code';
    }
    useTotp(user.id, code, now); // a wrong code keeps the attempt counted, so codes can't be guessed fast
  }
  failures.delete(key);
  return user;
}
