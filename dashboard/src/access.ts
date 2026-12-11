// Who may do what, all in one place.
import { accounts, type User } from './accounts.ts';
import type { Area, Level, Rights } from './roles.ts';

export type Rule = 'public' | 'user';
const PUBLIC = [['GET', '/healthz'], ['GET', '/api/me'], ['POST', '/api/setup'], ['POST', '/api/login']];

export function ruleFor(method: string, path: string): Rule {
  const p = path.toLowerCase().replace(/\/+$/, '');
  return PUBLIC.some(([m, route]) => m === (method === 'HEAD' ? 'GET' : method) && route === p) ? 'public' : 'user';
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
