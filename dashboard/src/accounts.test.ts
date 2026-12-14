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
  for (let i = 0; i < 5; i++) await assert.rejects(() => a.login('Anna', 'falsch', undefined, now), /falsch/);
  await assert.rejects(() => a.login('anna', 'ganzneu123', undefined, now + 500), /Zu viele Versuche/);
  now += 61_000;
  assert.equal((await a.login('Anna', 'ganzneu123', undefined, now) as { name: string }).name, 'Anna');
});

test('TOTP codes match RFC 6238', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890" in base32
  assert.equal(a.totpCode(secret, Math.floor(59 / 30)), '287082');
  assert.equal(a.totpCode(secret, Math.floor(1111111109 / 30)), '081804');
});

test('with TOTP on, a password alone is not enough and each code works once', async () => {
  const bob = await a.createUser('Bob', 'geheim123', false);
  const secret = a.newTotpSecret(), now = 2_000_000_000_000;
  const code = (at: number) => a.totpCode(secret, Math.floor(at / 30_000));
  assert.throws(() => a.enableTotp(bob.id, secret, '000000', now), /Code stimmt nicht/);
  a.enableTotp(bob.id, secret, code(now), now);
  assert.equal(await a.login('Bob', 'geheim123', undefined, now), 'code');
  await assert.rejects(() => a.login('Bob', 'geheim123', code(now), now), /Code stimmt nicht/); // used to turn it on
  assert.equal((await a.login('Bob', 'geheim123', code(now + 30_000), now + 30_000) as { name: string }).name, 'Bob');
  await assert.rejects(() => a.login('Bob', 'falsch', code(now + 60_000), now + 60_000), /falsch/);
  a.dropTotp(bob.id);
  assert.equal((await a.login('Bob', 'geheim123', undefined, now) as { name: string }).name, 'Bob');
});

test('a recovery code stands in for the app, once each, and goes with the second factor', async () => {
  const cara = await a.createUser('Cara', 'geheim123', false);
  const secret = a.newTotpSecret(), now = 2_000_000_000_000;
  const codes = a.enableTotp(cara.id, secret, a.totpCode(secret, Math.floor(now / 30_000)), now);
  assert.equal(codes.length, 10);
  assert.match(codes[0], /^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
  assert.ok(!JSON.stringify(a.getUser(cara.id)).includes(codes[0]));
  assert.equal((await a.login('Cara', 'geheim123', ` ${codes[0].toLowerCase().replace('-', '')} `, now) as { name: string }).name, 'Cara');
  await assert.rejects(() => a.login('Cara', 'geheim123', codes[0], now), /Code stimmt nicht/);
  a.useTotp(cara.id, codes[1], now);
  assert.equal(a.getUser(cara.id).recovery!.length, 8);
  a.dropTotp(cara.id);
  assert.equal(a.getUser(cara.id).recovery, undefined);
});

test.after(() => fs.rmSync('./.test-data/accounts', { recursive: true, force: true }));
