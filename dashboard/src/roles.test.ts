import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
process.env.DATA_DIR = './.test-data/roles';
fs.rmSync('./.test-data/roles', { recursive: true, force: true });
const a = await import('./accounts.ts');
const { can, rightsOf } = await import('./access.ts');
test.after(() => fs.rmSync('./.test-data/roles', { recursive: true, force: true }));

test('admins may everything, others only what their role on that server says', async () => {
  const admin = await a.createUser('chef', 'geheim123', true);
  const eve = await a.createUser('eve', 'geheim123', false);
  assert.ok(can(admin, 'abc', 'files', 'write'));
  assert.ok(!can(eve, 'abc', 'status', 'read'));
  a.setGrant(eve.id, 'abc', 'moderator');
  assert.ok(can(eve, 'abc', 'players', 'write'));
  assert.ok(can(eve, 'abc', 'files', 'read'));
  assert.ok(!can(eve, 'abc', 'files', 'write'));
  assert.ok(!can(eve, 'other', 'status', 'read'));
  a.setGrant(eve.id, 'abc', 'viewer'); // one role per user and server
  assert.ok(!can(eve, 'abc', 'players', 'write'));
});

test('roles can be changed, and deleting one takes the access with it', () => {
  const eve = a.accounts().users.find(u => u.name === 'eve')!;
  const role = a.saveRole(undefined, 'Nur Konsole', { console: 'write', mods: 'alles', erfunden: 'read' });
  assert.deepEqual(role.rights, { console: 'write', status: 'read' });
  a.setGrant(eve.id, 'abc', role.id);
  assert.deepEqual(rightsOf(eve, 'abc'), role.rights);
  assert.throws(() => a.saveRole(undefined, 'nur konsole', {}), /schon/);
  a.saveRole(role.id, 'Nur Logs', { logs: 'read' }); // takes effect without a new login
  assert.ok(!can(eve, 'abc', 'console', 'read') && can(eve, 'abc', 'logs', 'read'));
  a.deleteRole(role.id);
  assert.deepEqual(rightsOf(eve, 'abc'), {});
});

test('the last admin stays; deleted users and servers leave nothing behind', () => {
  const [admin, eve] = a.accounts().users;
  assert.throws(() => a.setAdmin(admin.id, false), /letzte Admin/);
  assert.throws(() => a.deleteUser(admin.id), /letzte Admin/);
  a.setGrant(eve.id, 'abc', 'viewer');
  a.dropServer('abc');
  assert.equal(a.accounts().grants.length, 0);
  a.setGrant(eve.id, 'abc', 'viewer');
  a.deleteUser(eve.id);
  assert.equal(a.accounts().grants.length, 0);
});
