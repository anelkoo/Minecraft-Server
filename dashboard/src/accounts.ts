// Users and their sessions, in /data/accounts.json. Read again when the file changes, so the
// password reset command works while the dashboard runs.
import fs from 'node:fs';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DATA } from './store.ts';
import { cleanRights, starterRoles, type Grant, type Role } from './roles.ts';

const FILE = `${DATA}/accounts.json`;
export const SESSION_DAYS = 30;
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export type Prefs = { lang?: 'de' | 'en'; calm?: boolean };
export type User = { id: string; name: string; passwordHash: string; isAdmin: boolean; prefs: Prefs; logins?: Record<string, string> };
type Session = { hash: string; userId: string; expires: number };
export type Accounts = { users: User[]; sessions: Session[]; roles: Role[]; grants: Grant[] };
/** Called after every change, e.g. to cut consoles of people who just lost the right. */
export const onChange: (() => void)[] = [];

let cache: Accounts | undefined, readAt = 0;
export function accounts(): Accounts {
  const at = fs.existsSync(FILE) ? fs.statSync(FILE).mtimeMs : 0;
  if (!cache || at !== readAt) {
    cache = { users: [], sessions: [], roles: starterRoles(), grants: [], ...(at ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}) } as Accounts;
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

export async function createUser(name: unknown, password: unknown, isAdmin: boolean) {
  const clean = String(name ?? '').trim();
  if (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(clean)) throw bad('Der Name braucht 2 bis 32 Zeichen: Buchstaben, Ziffern, Punkt, Bindestrich');
  const passwordHash = await hashPassword(checkPassword(password));
  if (byName(clean)) throw bad('Diesen Namen gibt es schon'); // after the await, so two requests can't both pass
  const user: User = { id: randomBytes(4).toString('hex'), name: clean, passwordHash, isAdmin, prefs: {} };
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
  saveAccounts();
}

/** Links (or with null: unlinks) an account at Google, GitHub, …; one belongs to one user only. */
export function setLogin(userId: string, provider: string, sub: string | null, name = provider) {
  const user = getUser(userId);
  if (sub && userByLogin(provider, sub) && userByLogin(provider, sub) !== user) throw bad(`Dieses ${name}-Konto gehört schon zu einem anderen Nutzer`);
  const { [provider]: _old, ...rest } = user.logins ?? {};
  user.logins = sub ? { ...rest, [provider]: sub } : rest;
  saveAccounts();
}
export const userByLogin = (provider: string, sub: string) => accounts().users.find(u => u.logins?.[provider] === sub);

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

export async function login(name: unknown, password: unknown, now = Date.now()) {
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
  const ok = await verifyPassword(String(password ?? '').slice(0, 200), user?.passwordHash ?? DUMMY).finally(() => checking--);
  if (!user || !ok) throw bad('Name oder Passwort falsch', 401);
  failures.delete(key);
  return user;
}
