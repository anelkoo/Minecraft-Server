// Who may do what, all in one place: one line per route. A route that isn't listed is for admins only.
import { accounts, type User } from './accounts.ts';
import type { Area, Level, Rights } from './roles.ts';

/** public = no login; user = any login, the handler narrows it down; [area, level] = that right on the server :id. */
export type Rule = 'public' | 'user' | 'admin' | [Area, Level];

const S = '/api/servers/:id';
export const ROUTES: [string, string, Rule][] = [
  ['GET', '/healthz', 'public'],
  ['GET', '/api/me', 'public'],
  ['POST', '/api/setup', 'public'],
  ['POST', '/api/login', 'public'],
  ['GET', '/api/oauth/:provider/start', 'public'],
  ['GET', '/api/oauth/:provider/callback', 'public'],
  ['DELETE', '/api/me/logins/:provider', 'user'],
  ['POST', '/api/passkey/options', 'public'],
  ['POST', '/api/passkey/login', 'public'],
  ['POST', '/api/me/passkeys/options', 'user'],
  ['POST', '/api/me/passkeys', 'user'],
  ['DELETE', '/api/me/passkeys', 'user'],
  ['POST', '/api/me/passkeys/:id', 'user'],
  ['DELETE', '/api/me/passkeys/:id', 'user'],
  ['POST', '/api/me/totp/options', 'user'],
  ['POST', '/api/me/totp', 'user'],
  ['DELETE', '/api/me/totp', 'user'],
  ['GET', '/api/invites/:token', 'public'],
  ['POST', '/api/invites/:token/register', 'public'],
  ['POST', '/api/logout', 'user'],
  ['POST', '/api/me/password', 'user'],
  ['POST', '/api/me/prefs', 'user'],
  ['GET', '/api/status', 'user'], // only the servers the user may see
  ['GET', '/api/versions', 'user'],
  ['GET', '/api/modrinth/search', 'user'],

  ['POST', '/api/servers', 'admin'],
  ['DELETE', S, 'admin'],
  ['POST', '/api/stop-all', 'admin'],
  ['GET', '/api/orphan-backups', 'admin'],
  ['POST', '/api/playit/claim', 'admin'],
  ['POST', `${S}/tunnel`, 'admin'],
  ['DELETE', '/api/users/:id/logins/:provider', 'admin'],
  ['DELETE', '/api/users/:id/passkeys', 'admin'],
  ['DELETE', '/api/users/:id/totp', 'admin'],
  ['GET', '/api/invites', 'admin'],
  ['POST', '/api/invites', 'admin'],
  ['DELETE', '/api/invites/:id', 'admin'],
  ['GET', '/api/remote', 'admin'],
  ['POST', '/api/remote', 'admin'],
  ['GET', '/api/users', 'admin'],
  ['POST', '/api/users', 'admin'],
  ['PATCH', '/api/users/:id', 'admin'],
  ['POST', '/api/users/:id/password', 'admin'],
  ['DELETE', '/api/users/:id', 'admin'],
  ['POST', '/api/roles', 'admin'],
  ['PUT', '/api/roles/:id', 'admin'],
  ['DELETE', '/api/roles/:id', 'admin'],
  ['PUT', `${S}/access`, 'admin'],

  ['PATCH', S, 'user'], // depends on what is changed, see patchNeeds
  ['POST', `${S}/:action`, ['power', 'write']],
  ['POST', `${S}/command`, ['console', 'write']],
  ['GET', `${S}/players`, ['players', 'read']],
  ['POST', `${S}/players`, ['players', 'write']],
  ['GET', `${S}/check`, ['mods', 'read']],
  ['GET', `${S}/friends.mrpack`, ['mods', 'read']],
  ['POST', `${S}/mods`, ['mods', 'write']],
  ['DELETE', `${S}/mods/:slug`, ['mods', 'write']],
  ['POST', `${S}/jars`, ['mods', 'write']],
  ['DELETE', `${S}/jars/:name`, ['mods', 'write']],
  ['POST', `${S}/packs/apply`, ['mods', 'write']],
  ['POST', `${S}/mrpack`, ['mods', 'write']],
  ['POST', `${S}/modpacks`, ['mods', 'write']],
  ['DELETE', `${S}/packs/:date`, ['mods', 'write']],
  ['POST', `${S}/packfiles`, ['mods', 'write']],
  ['DELETE', `${S}/packfiles/:type/:name`, ['mods', 'write']],
  ['POST', `${S}/loader`, ['settings', 'write']],
  ['GET', `${S}/backups`, ['backups', 'read']],
  ['POST', `${S}/backups`, ['backups', 'write']],
  ['POST', `${S}/backups/prune`, ['backups', 'write']],
  ['POST', `${S}/backups/:file/restore`, ['backups', 'write']],
  ['DELETE', `${S}/backups/:file`, ['backups', 'write']],
  ['GET', `${S}/logs`, ['logs', 'read']],
  ['GET', `${S}/logs/:file`, ['logs', 'read']],
  ['GET', `${S}/files`, ['files', 'read']],
  ['GET', `${S}/files/content`, ['files', 'read']],
  ['GET', `${S}/files/download`, ['files', 'read']],
  ['PUT', `${S}/files/content`, ['files', 'write']],
  ['POST', `${S}/files/upload`, ['files', 'write']],
  ['POST', `${S}/files/new`, ['files', 'write']],
  ['POST', `${S}/files/rename`, ['files', 'write']],
  ['POST', `${S}/files/delete`, ['files', 'write']],
  ['POST', `${S}/files/unzip`, ['files', 'write']],
  ['POST', `${S}/files/zip`, ['files', 'write']],
];

// Matches like Express does (any case, optional slash at the end). :id is captured.
const patterns = ROUTES.map(([method, path, rule]) => ({
  method, rule, re: new RegExp(`^${path.replaceAll('.', '\\.').replace(/:\w+/g,
    name => (name === ':id' ? '([^/]+)' : name === ':action' ? '(?:start|stop|restart)' : '[^/]+'))}/?$`, 'i'),
}));

export function ruleFor(method: string, path: string): { rule: Rule; serverId?: string } {
  const m = method === 'HEAD' ? 'GET' : method;
  for (const p of patterns) {
    const match = p.method === m && p.re.exec(path);
    if (match) return { rule: p.rule, serverId: match[1] };
  }
  return { rule: 'admin' };
}

const roleOf = (user: User, serverId: string) => {
  const grant = accounts().grants.find(g => g.userId === user.id && g.serverId === serverId);
  return grant && accounts().roles.find(r => r.id === grant.roleId);
};
export const rightsOf = (user: User, serverId: string): Rights => roleOf(user, serverId)?.rights ?? {};

export function can(user: User, serverId: string, area: Area, level: Level) {
  if (user.isAdmin) return true;
  const has = rightsOf(user, serverId)[area];
  return has === 'write' || (has === 'read' && level === 'read');
}

/**
 * Which areas a settings change touches: the whitelist switch belongs to the players, the modpack to the
 * mods, and how many backups are kept to the backups (lowering it deletes them).
 */
export function patchNeeds(body: any, keep: number): Area[] {
  const { settings, modpack, backupKeep, ...rest } = body ?? {};
  const { whitelist, ...other } = settings ?? {};
  const whitelistOnly = whitelist !== undefined && !Object.keys(other).length && !Object.keys(rest).length && backupKeep === undefined;
  const needs: Area[] = [];
  if (whitelistOnly) needs.push('players');
  if (modpack !== undefined) needs.push('mods');
  if (backupKeep !== undefined && Number(backupKeep) !== keep) needs.push('backups');
  if ((!whitelistOnly && (settings || backupKeep !== undefined || Object.keys(rest).length)) || !needs.length) needs.push('settings');
  return needs;
}
