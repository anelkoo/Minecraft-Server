import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
process.env.DATA_DIR = './.test-data/access';
fs.rmSync('./.test-data/access', { recursive: true, force: true });
const { app } = await import('./server.ts');
const { ruleFor } = await import('./access.ts');

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
test.after(() => { server.close(); fs.rmSync('./.test-data/access', { recursive: true, force: true }); });

const routes = (app as any).router.stack.filter((l: any) => l.route)
  .flatMap((l: any) => Object.keys(l.route.methods).map(m => [m.toUpperCase(), l.route.path.replace(/:\w+/g, 'x')]));
const call = (method: string, path: string, cookie = '', body?: unknown) => fetch(base + path, {
  method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
});

test('without a session only the listed routes answer', async () => {
  assert.ok(routes.length > 40, `only ${routes.length} routes found`);
  for (const [method, path] of routes) {
    if (ruleFor(method, path) === 'public') continue;
    assert.equal((await call(method, path)).status, 401, `${method} ${path}`);
  }
  assert.equal((await call('GET', '/API/Status/')).status, 401);
});

test('first admin, once; then sign in and out', async () => {
  assert.deepEqual(await (await call('GET', '/api/me')).json(), { setup: true, user: null });
  const first = await call('POST', '/api/setup', '', { name: 'chef', password: 'geheim123' });
  assert.equal(first.status, 200);
  const header = first.headers.get('set-cookie')!;
  assert.match(header, /^session=[\w-]+;.*HttpOnly.*SameSite=Lax/);
  assert.doesNotMatch(header, /Secure/); // plain http
  const cookie = header.split(';')[0];
  assert.equal((await (await call('GET', '/api/me', cookie)).json()).user.name, 'chef');
  assert.equal((await call('POST', '/api/setup', '', { name: 'zweiter', password: 'geheim123' })).status, 400);
  assert.equal((await call('GET', '/api/orphan-backups', cookie)).status, 200);
  await call('POST', '/api/me/prefs', cookie, { lang: 'en', calm: true, isAdmin: false });
  assert.deepEqual((await (await call('GET', '/api/me', cookie)).json()).user, { name: 'chef', isAdmin: true, prefs: { lang: 'en', calm: true } });
  await call('POST', '/api/logout', cookie);
  assert.equal((await call('GET', '/api/orphan-backups', cookie)).status, 401);
  assert.equal((await call('POST', '/api/login', '', { name: 'chef', password: 'falsch123' })).status, 401);
});
