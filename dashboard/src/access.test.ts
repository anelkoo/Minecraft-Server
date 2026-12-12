import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
process.env.DATA_DIR = './.test-data/access';
fs.rmSync('./.test-data/access', { recursive: true, force: true });
const { app } = await import('./server.ts');
const { ROUTES, ruleFor, patchNeeds } = await import('./access.ts');
const auth = await import('./accounts.ts');

const server = app.listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
test.after(() => { server.close(); fs.rmSync('./.test-data/access', { recursive: true, force: true }); });

const routes = (app as any).router.stack.filter((l: any) => l.route)
  .flatMap((l: any) => Object.keys(l.route.methods).map(m => [m.toUpperCase(), l.route.path as string]));
const filled = (path: string) => path.replace(':action', 'start').replace(/:\w+/g, 'x');
const isPublic = (method: string, path: string) => ruleFor(method, filled(path)).rule === 'public';
const call = (method: string, path: string, cookie = '', body?: unknown) => fetch(base + path, {
  method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
});

test('without a session only the listed routes answer', async () => {
  assert.ok(routes.length > 40, `only ${routes.length} routes found`);
  for (const [method, path] of routes) {
    if (isPublic(method, path)) continue;
    assert.equal((await call(method, filled(path))).status, 401, `${method} ${path}`);
  }
  assert.equal((await call('GET', '/API/Status/')).status, 401);
});

test('first admin, once; then sign in and out', async () => {
  assert.deepEqual(await (await call('GET', '/api/me')).json(), { setup: true, providers: [], user: null });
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
  assert.deepEqual((await (await call('GET', '/api/me', cookie)).json()).user, { name: 'chef', isAdmin: true, prefs: { lang: 'en', calm: true }, logins: [] });
  await call('POST', '/api/logout', cookie);
  assert.equal((await call('GET', '/api/orphan-backups', cookie)).status, 401);
  assert.equal((await call('POST', '/api/login', '', { name: 'chef', password: 'falsch123' })).status, 401);
});

test('every route is listed, none by accident', () => {
  const listed = ROUTES.map(([m, p]) => `${m} ${p}`);
  assert.deepEqual(routes.map(([m, p]) => `${m} ${p}`).filter(r => !listed.includes(r)), []);
  assert.deepEqual(listed.filter(r => !routes.some(([m, p]) => `${m} ${p}` === r)), []);
  assert.equal(ruleFor('GET', '/api/neu').rule, 'admin');
});

test('without the right every route says 403, and a viewer changes nothing', async () => {
  const user = await auth.createUser('gast', 'geheim123', false);
  const cookie = `session=${auth.newSession(user.id)}`;
  const guarded = ROUTES.filter(([m, p, rule]) => rule !== 'public' && (rule !== 'user' || m === 'PATCH'));
  for (const [method, path] of guarded) assert.equal((await call(method, filled(path), cookie)).status, 403, `${method} ${path}`);
  auth.setGrant(user.id, 'x', 'viewer');
  for (const [method, path] of guarded.filter(([m]) => m !== 'GET')) assert.equal((await call(method, filled(path), cookie)).status, 403, `viewer ${method} ${path}`);
  assert.deepEqual((await (await call('GET', '/api/status', cookie)).json()).playit.claim, undefined);
});

test('a settings change needs the rights for what it touches', () => {
  assert.deepEqual(patchNeeds({ settings: { whitelist: true } }, 10), ['players']);
  assert.deepEqual(patchNeeds({ modpack: null }, 10), ['mods']);
  assert.deepEqual(patchNeeds({ name: 'a', backupKeep: 10, settings: { whitelist: true, pvp: true } }, 10), ['settings']);
  assert.deepEqual(patchNeeds({ backupKeep: 1 }, 10), ['backups', 'settings']);
  assert.deepEqual(patchNeeds({}, 10), ['settings']);
});

test('the admin manages users and roles, hashes never leave the server', async () => {
  const chef = auth.accounts().users.find(u => u.name === 'chef')!;
  const cookie = `session=${auth.newSession(chef.id)}`;
  assert.equal((await call('POST', '/api/users', cookie, { name: 'neu', password: 'geheim123', isAdmin: 'ja' })).status, 200);
  const list = await (await call('GET', '/api/users', cookie)).text();
  assert.doesNotMatch(list, /scrypt|passwordHash/);
  const neu = JSON.parse(list).users.find((u: any) => u.name === 'neu');
  assert.equal(neu.isAdmin, false);
  const role = await (await call('POST', '/api/roles', cookie, { name: 'Test', rights: { logs: 'read' } })).json();
  assert.deepEqual(role.rights, { logs: 'read', status: 'read' });
  assert.equal((await call('PATCH', `/api/users/${chef.id}`, cookie, { isAdmin: false })).status, 400);
  assert.equal((await call('DELETE', `/api/users/${neu.id}`, cookie)).status, 200);
  assert.equal((await call('DELETE', `/api/roles/${role.id}`, cookie)).status, 200);
});

test('Google, GitHub, Discord: only when configured, only for linked accounts, only in the asking browser', async () => {
  const get = (path: string, cookie = '') => fetch(base + path, { headers: { cookie }, redirect: 'manual' });
  assert.deepEqual((await (await get('/api/me')).json()).providers, []);
  for (const p of ['google', 'github', 'discord', 'constructor']) assert.equal((await get(`/api/oauth/${p}/start`)).headers.get('location'), '/', p);

  const claims: any = { aud: 'app', sub: 'g-1', iss: 'https://accounts.google.com', exp: Date.now() / 1000 + 600 };
  let account = 1;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    const to = String(url);
    if (to === 'https://oauth2.googleapis.com/token') return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` });
    if (to === 'https://github.com/login/oauth/access_token' || to === 'https://discord.com/api/oauth2/token') return Response.json({ access_token: 'at' });
    if (to === 'https://api.github.com/user' || to === 'https://discord.com/api/users/@me') return Response.json({ id: account });
    return real(url, init);
  }) as typeof fetch;
  const round = async (p: string, session = '', change: object = {}, forge = false, answerAs = p) => {
    const start = await get(`/api/oauth/${p}/start`, session);
    const to = new URL(start.headers.get('location')!);
    assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
    const flow = start.headers.get('set-cookie')!.split(';')[0];
    Object.assign(claims, { aud: 'app', nonce: to.searchParams.get('nonce') }, change);
    return get(`/api/oauth/${answerAs}/callback?state=${to.searchParams.get('state')}&code=c`, [forge ? 'oauth_state=other' : flow, session].join('; '));
  };
  const where = async (r: Promise<Response>) => (await r).headers.get('location');
  try {
    for (const p of ['google', 'github', 'discord']) {
      Object.assign(process.env, { [`${p.toUpperCase()}_CLIENT_ID`]: 'app', [`${p.toUpperCase()}_CLIENT_SECRET`]: 's' });
      assert.equal(await where(round(p)), `/?login=unknown&with=${p}`); // not linked
      const eva = await auth.createUser(`eva-${p}`, 'geheim123', false);
      const session = `session=${auth.newSession(eva.id)}`;
      assert.equal(await where(round(p, session, {}, true)), `/?login=failed&with=${p}`);
      assert.equal(await where(round(p, session)), `/?login=linked&with=${p}`);
      const login = await round(p);
      assert.equal(login.headers.get('location'), '/');
      assert.match(login.headers.get('set-cookie')!, /session=/);
      const tom = await auth.createUser(`tom-${p}`, 'geheim123', false);
      assert.equal(await where(round(p, `session=${auth.newSession(tom.id)}`)), `/?login=taken&with=${p}`);
    }
    assert.equal(await where(round('google', '', { aud: 'someone-else' })), '/?login=failed&with=google');
    assert.equal(await where(round('google', '', { nonce: 'old' })), '/?login=failed&with=google');
    assert.equal(await where(round('github', '', {}, false, 'discord')), '/?login=failed&with=discord'); // flow of another provider
  } finally {
    globalThis.fetch = real;
    for (const p of ['GOOGLE', 'GITHUB', 'DISCORD']) delete process.env[`${p}_CLIENT_ID`];
  }
});
