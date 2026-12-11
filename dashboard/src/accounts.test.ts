import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
process.env.DATA_DIR = './.test-data/accounts';
fs.rmSync('./.test-data/accounts', { recursive: true, force: true });
const a = await import('./accounts.ts');

test('passwords are salted and never stored as typed', async () => {
  const one = await a.hashPassword('geheim123'), two = await a.hashPassword('geheim123');
  assert.notEqual(one, two);
  assert.ok(!one.includes('geheim123'));
  assert.ok(await a.verifyPassword('geheim123', one));
  assert.ok(!(await a.verifyPassword('geheim124', one)));
});

test('users, sessions and expiry', async () => {
  await assert.rejects(() => a.createUser('x', 'geheim123', true));
  await assert.rejects(() => a.createUser('Anna', 'kurz', true));
  const anna = await a.createUser('Anna', 'geheim123', true);
  await assert.rejects(() => a.createUser('anna', 'geheim123', false));
  const token = a.newSession(anna.id);
  assert.ok(!fs.readFileSync('./.test-data/accounts/accounts.json', 'utf8').includes(token));
  assert.equal(a.sessionUser(`x=1; session=${token}`)?.name, 'Anna');
  assert.equal(a.sessionUser('session=falsch'), undefined);
  assert.equal(a.sessionUser(`session=${token}`, Date.now() + 31 * 86400_000), undefined);
  await a.setPassword(anna.id, 'ganzneu123'); // signs out everywhere
  assert.equal(a.sessionUser(`session=${token}`), undefined);
});

test('wrong passwords lead to a growing wait, which ends', async () => {
  let now = 1_000_000;
  for (let i = 0; i < 5; i++) await assert.rejects(() => a.login('Anna', 'falsch', now), /falsch/);
  await assert.rejects(() => a.login('anna', 'ganzneu123', now + 500), /Zu viele Versuche/);
  now += 61_000;
  assert.equal((await a.login('Anna', 'ganzneu123', now)).name, 'Anna');
});

test.after(() => fs.rmSync('./.test-data/accounts', { recursive: true, force: true }));
