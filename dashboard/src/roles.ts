// What can be granted. A role gives per area nothing, reading or changing; changing includes reading.
export const AREAS = ['status', 'power', 'console', 'logs', 'players', 'mods', 'backups', 'settings', 'files'] as const;
export type Area = (typeof AREAS)[number];
export type Level = 'read' | 'write';
export type Rights = Partial<Record<Area, Level>>;
export type Role = { id: string; name: string; rights: Rights };
export type Grant = { userId: string; serverId: string; roleId: string };

const all = (level: Level) => Object.fromEntries(AREAS.map(a => [a, level])) as Rights;

// Seeded once; the admin can change and delete them like any other role. "Verwalter" may change
// everything: deleting servers is reserved for admins anyway.
export const starterRoles = (): Role[] => [
  { id: 'viewer', name: 'Zuschauer', rights: all('read') },
  { id: 'moderator', name: 'Moderator', rights: { ...all('read'), players: 'write', console: 'write' } },
  { id: 'manager', name: 'Verwalter', rights: all('write') },
];

/** Only known areas and levels survive; whoever may do something at a server also sees it. */
export function cleanRights(input: unknown): Rights {
  const out: Rights = {};
  for (const area of AREAS) {
    const level = (input as Rights | undefined)?.[area];
    if (level === 'read' || level === 'write') out[area] = level;
  }
  if (Object.keys(out).length) out.status ??= 'read';
  return out;
}
