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
  assert.deepEqual((await (await call('GET', '/api/me', cookie)).json()).user, { name: 'chef', isAdmin: true, prefs: { lang: 'en', calm: true }, logins: [], hasPassword: true, passkeys: [], totp: false });
  await call('POST', '/api/logout', cookie);
  assert.equal((await call('GET', '/api/orphan-backups', cookie)).status, 401);
  assert.equal((await call('POST', '/api/login', '', { name: 'chef', password: 'falsch123' })).status, 401);
});

test('with two-factor on, the password alone gives no session', async () => {
  const user = await auth.createUser('zwei', 'geheim123', false);
  const cookie = `session=${auth.newSession(user.id)}`;
  const { secret, uri } = await (await call('POST', '/api/me/totp/options', cookie)).json();
  assert.match(uri, new RegExp(`^otpauth://totp/McServer:zwei\\?secret=${secret}&issuer=McServer$`));
  const step = Math.floor(Date.now() / 30_000);
  assert.equal((await call('POST', '/api/me/totp', cookie, { secret, code: auth.totpCode(secret, step) })).status, 200);
  assert.equal((await (await call('GET', '/api/me', cookie)).json()).user.totp, true);
  const half = await call('POST', '/api/login', '', { name: 'zwei', password: 'geheim123' });
  assert.deepEqual(await half.json(), { code: true });
  assert.equal(half.headers.get('set-cookie'), null);
  const full = await call('POST', '/api/login', '', { name: 'zwei', password: 'geheim123', code: auth.totpCode(secret, step + 1) });
  assert.match(full.headers.get('set-cookie') ?? '', /^session=/);
  assert.equal((await call('DELETE', '/api/me/totp', cookie, { code: '000000' })).status, 400);
  assert.equal(auth.getUser(user.id).totp, secret);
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

test('invite links: only with a valid link, never an admin, the last use only once', async () => {
  const admin = `session=${auth.newSession((await auth.createUser('boss', 'geheim123', true)).id)}`;
  const send = (method: string, path: string, body?: object, cookie = '') => fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const role = auth.accounts().roles[0].id;
  assert.equal((await send('POST', '/api/invites', { serverId: 'x', roleId: role, uses: 1, days: 1 })).status, 401);
  const invite = (uses: number) => auth.createInvite('aaaaaa', role, uses, 1);
  assert.throws(() => auth.createInvite('aaaaaa', role, 0, 1));
  assert.throws(() => auth.createInvite('aaaaaa', 'nope', 1, 1));

  const token = invite(1);
  assert.equal((await send('POST', `/api/invites/${token}/register`, { name: 'boss', password: 'geheim123' })).status, 400); // taken name keeps the use
  const both = await Promise.all(['anna', 'ben'].map((name) => send('POST', `/api/invites/${token}/register`, { name, password: 'geheim123', isAdmin: true })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410]);
  const made = auth.accounts().users.find((u) => u.name === 'anna' || u.name === 'ben')!;
  assert.equal(made.isAdmin, false);
  assert.deepEqual(auth.accounts().grants.filter((g) => g.userId === made.id), [{ userId: made.id, serverId: 'aaaaaa', roleId: role }]);
  assert.throws(() => auth.findInvite(invite(1), Date.now() + 2 * 86400_000));
  const revoked = invite(5);
  auth.dropInvite(auth.findInvite(revoked).id);
  assert.equal((await send('POST', `/api/invites/${revoked}/register`, { name: 'carl', password: 'geheim123' })).status, 410);
  assert.equal((await send('GET', '/api/invites', undefined, admin)).status, 200);

  // Without a password: password sign-in fails cleanly, and the only way in can't be removed.
  const sam = await auth.register(invite(1), 'sam', undefined, { provider: 'steam', sub: '1' });
  assert.equal((await send('POST', '/api/login', { name: 'sam', password: 'geheim123' })).status, 401);
  assert.throws(() => auth.setLogin(sam.id, 'steam', null), /einzige Anmeldung/);
});

test('Steam: only what Steam itself confirms gets in', async () => {
  process.env.STEAM_LOGIN = 'true';
  const real = globalThis.fetch;
  let valid = true;
  globalThis.fetch = (async (url: any, init: any) => String(url) === 'https://steamcommunity.com/openid/login' ? new Response(`ns:x\nis_valid:${valid}\n`) : real(url, init)) as typeof fetch;
  try {
    const user = await auth.createUser('gabe', 'geheim123', false);
    auth.setLogin(user.id, 'steam', '76561190000000001');
    const round = async (change: Record<string, string> = {}) => {
      const start = await fetch(`${base}/api/oauth/steam/start`, { redirect: 'manual' });
      const returnTo = new URL(start.headers.get('location')!).searchParams.get('openid.return_to')!;
      const id = 'https://steamcommunity.com/openid/id/76561190000000001';
      const params = new URLSearchParams({ state: new URL(returnTo).searchParams.get('state')!, 'openid.claimed_id': id, 'openid.identity': id,
        'openid.op_endpoint': 'https://steamcommunity.com/openid/login', 'openid.return_to': returnTo, 'openid.signed': 'claimed_id,identity,return_to,response_nonce', ...change });
      const cookie = start.headers.get('set-cookie')!.split(';')[0];
      return (await fetch(`${base}/api/oauth/steam/callback?${params}`, { headers: { cookie }, redirect: 'manual' })).headers.get('location');
    };
    assert.equal(await round(), '/');
    for (const change of [{ 'openid.claimed_id': 'https://evil.example/openid/id/76561190000000001' }, { 'openid.op_endpoint': 'https://evil.example' },
      { 'openid.return_to': 'http://other.example/cb' }, { 'openid.signed': 'claimed_id' }, { state: 'other' }] as Record<string, string>[]) assert.equal(await round(change), '/?login=failed&with=steam', JSON.stringify(change));
    valid = false;
    assert.equal(await round(), '/?login=failed&with=steam');
  } finally {
    globalThis.fetch = real;
    delete process.env.STEAM_LOGIN;
  }
});

test('passkeys: a signature for this site with our challenge, once', async () => {
  const { generateKeyPairSync, createHash, sign, randomBytes } = await import('node:crypto');
  const http = await import('node:http');
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const port = new URL(base).port, host = `localhost:${port}`, origin = `http://${host}`;
  // fetch may not set Host and Origin, so the requests go out by hand, as the browser on localhost would send them.
  const post = (path: string, body: object, cookie = '') => new Promise<{ status: number; body: any; cookie: string }>((ok) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { host, origin, cookie, 'content-type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => ok({ status: res.statusCode!, body: text.startsWith('{') ? JSON.parse(text) : null, cookie: String(res.headers['set-cookie']?.[0] ?? '').split(';')[0] }));
    });
    req.end(JSON.stringify(body));
  });
  const b64 = (v: Buffer | string) => Buffer.from(v).toString('base64url');
  const authData = (rp: string, flags = 5) => Buffer.concat([createHash('sha256').update(rp).digest(), Buffer.from([flags, 0, 0, 0, 0])]);
  const client = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin }));
  const user = await auth.createUser('paula', 'geheim123', false);
  const session = `session=${auth.newSession(user.id)}`;
  const id = b64(randomBytes(32));

  const { body: options } = await post('/api/me/passkeys/options', {}, session);
  assert.equal((await post('/api/me/passkeys', { id, publicKey: b64(publicKey.export({ format: 'der', type: 'spki' })), authenticatorData: b64(authData('localhost')),
    clientDataJSON: b64(client('webauthn.create', options.challenge)) }, session)).status, 200);

  const attempt = async ({ rp = 'localhost', flags = 5, tamper = false, challenge = '' } = {}) => {
    const issued = await post('/api/passkey/options', {});
    const data = authData(rp, flags), json = client('webauthn.get', challenge || issued.body.challenge);
    const signature = sign('sha256', Buffer.concat([data, createHash('sha256').update(json).digest()]), privateKey);
    if (tamper) signature[signature.length - 1] ^= 1;
    const body = { id, authenticatorData: b64(data), clientDataJSON: b64(json), signature: b64(signature) };
    return { result: await post('/api/passkey/login', body, issued.cookie), body, cookie: issued.cookie };
  };
  const good = await attempt();
  assert.equal(good.result.status, 200);
  assert.match(good.result.cookie, /^session=/);
  assert.equal((await post('/api/passkey/login', good.body, good.cookie)).status, 400); // replay
  for (const wrong of [{ rp: 'evil.example' }, { flags: 1 }, { tamper: true }, { challenge: 'made-up' }]) assert.equal((await attempt(wrong)).result.status, 400, JSON.stringify(wrong));

  // Names and single removal; the last way into an account stays.
  const mine = async () => (await (await call('GET', '/api/me', session)).json()).user.passkeys;
  assert.equal((await mine())[0].name, '');
  assert.equal((await call('POST', `/api/me/passkeys/${id}`, session, { name: '  Laptop  ' })).status, 200);
  assert.equal((await mine())[0].name, 'Laptop');
  assert.equal((await call('POST', '/api/me/passkeys/nope', session, { name: 'x' })).status, 404);
  auth.addPasskey(user.id, { id: 'second', publicKey: '', rpId: 'localhost', created: 0, name: 'Phone' });
  assert.equal((await call('DELETE', '/api/me/passkeys/second', session)).status, 200);
  assert.deepEqual((await mine()).map((k: { id: string }) => k.id), [id]);
  user.passwordHash = '';
  assert.equal((await call('DELETE', `/api/me/passkeys/${id}`, session)).status, 400);
  assert.equal((await mine()).length, 1);
});

test('invite links: creating the account through a service', async () => {
  Object.assign(process.env, { GITHUB_CLIENT_ID: 'app', GITHUB_CLIENT_SECRET: 's' });
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url) === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'at' });
    if (String(url) === 'https://api.github.com/user') return Response.json({ id: 4242 });
    return real(url, init);
  }) as typeof fetch;
  try {
    const get = (path: string, cookie = '') => fetch(base + path, { headers: { cookie }, redirect: 'manual' });
    const start = (token: string, name: string) => get(`/api/oauth/github/start?invite=${token}&name=${name}`);
    const finish = async (res: Response) => {
      const state = new URL(res.headers.get('location')!).searchParams.get('state');
      return get(`/api/oauth/github/callback?state=${state}&code=c`, res.headers.get('set-cookie')!.split(';')[0]);
    };
    const role = auth.accounts().roles[0].id;
    const token = auth.createInvite('aaaaaa', role, 1, 1);
    const done = await finish(await start(token, 'neu'));
    assert.equal(done.headers.get('location'), '/');
    assert.match(done.headers.get('set-cookie')!, /session=/);
    const user = auth.accounts().users.find((u) => u.name === 'neu')!;
    assert.deepEqual([user.isAdmin, user.passwordHash, user.logins], [false, '', { github: '4242' }]);
    assert.deepEqual(auth.accounts().grants.filter((g) => g.userId === user.id), [{ userId: user.id, serverId: 'aaaaaa', roleId: role }]);
    assert.throws(() => auth.findInvite(token));

    const next = auth.createInvite('aaaaaa', role, 1, 1);
    assert.equal((await finish(await start(next, 'zweit'))).headers.get('location'), `/?login=taken&with=github#/invite/${next}`);
    auth.findInvite(next); // still usable
    for (const [t, name] of [[token, 'spaet'], ['bogus', 'spaet'], [next, 'neu']]) {
      assert.equal((await start(t, name)).headers.get('location'), `/?login=refused&with=github#/invite/${t}`);
    }
  } finally {
    globalThis.fetch = real;
    delete process.env.GITHUB_CLIENT_ID;
  }
});
