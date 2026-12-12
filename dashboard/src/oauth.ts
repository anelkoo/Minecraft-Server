// "Sign in with Google / GitHub / Discord": the OAuth 2 code flow. A provider is only there when its
// <NAME>_CLIENT_ID and <NAME>_CLIENT_SECRET are set. Steam speaks OpenID 2.0 instead, needs no registration
// and is switched on with STEAM_LOGIN=true.
import { createHash, randomBytes } from 'node:crypto';

const STEAM = 'https://steamcommunity.com/openid/login', NS = 'http://specs.openid.net/auth/2.0';

type Provider = { name: string; authorize: string; token: string; scope: string; extra?: Record<string, string>; user?: string };
// Without `user` the answer is an OpenID Connect ID token (Google); the others are asked who the access token belongs to.
const PROVIDERS: Record<string, Provider> = {
  google: { name: 'Google', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid', extra: { prompt: 'select_account' } },
  github: { name: 'GitHub', authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', scope: '', user: 'https://api.github.com/user' },
  discord: { name: 'Discord', authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', scope: 'identify', user: 'https://discord.com/api/users/@me' },
  steam: { name: 'Steam', authorize: STEAM, token: '', scope: '' },
};
const env = (provider: string) => ({ id: process.env[`${provider.toUpperCase()}_CLIENT_ID`]?.trim() ?? '', secret: process.env[`${provider.toUpperCase()}_CLIENT_SECRET`]?.trim() ?? '' });
export const configured = (provider: string) => Object.hasOwn(PROVIDERS, provider)
  && (provider === 'steam' ? process.env.STEAM_LOGIN?.trim().toLowerCase() === 'true' : !!(env(provider).id && env(provider).secret));
export const available = () => Object.keys(PROVIDERS).filter(configured).map((id) => ({ id, name: PROVIDERS[id].name }));
export const nameOf = (provider: string) => PROVIDERS[provider]?.name ?? provider;
// Only for the server log; the page just learns that it did not work.
const refused = (why: string) => new Error(why);
const random = () => randomBytes(32).toString('base64url');

export type Join = { token: string; name: string }; // signing up through an invite link
type Flow = { provider: string; nonce: string; verifier: string; redirect: string; userId?: string; join?: Join; expires: number };
const flows = new Map<string, Flow>(); // by state, kept for ten minutes

/** `userId`: a signed-in user who links their account; without it this is a sign-in. */
export function begin(provider: string, redirect: string, userId?: string, join?: Join, now = Date.now()) {
  for (const [state, f] of flows) if (f.expires < now || flows.size > 500) flows.delete(state);
  const p = PROVIDERS[provider], state = random(), flow: Flow = { provider, nonce: random(), verifier: random(), redirect, userId, join, expires: now + 10 * 60_000 };
  flows.set(state, flow);
  if (provider === 'steam') return { state, url: `${STEAM}?${new URLSearchParams({
    'openid.ns': NS, 'openid.mode': 'checkid_setup', 'openid.return_to': `${redirect}?state=${state}`, 'openid.realm': new URL(redirect).origin,
    'openid.identity': `${NS}/identifier_select`, 'openid.claimed_id': `${NS}/identifier_select`,
  })}` };
  const url = `${p.authorize}?${new URLSearchParams({
    client_id: env(provider).id, response_type: 'code', redirect_uri: redirect, scope: p.scope, state, ...p.extra,
    ...(p.user ? {} : { nonce: flow.nonce }),
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`;
  return { state, url };
}

/** Takes the answer of the provider; returns who signed in there and what the flow was for. */
export async function finish(provider: string, query: Record<string, unknown>, cookie: string | undefined, now = Date.now()) {
  const text = (key: string) => String(query[key] ?? '').slice(0, 4000);
  const state = text('state'), code = text('code');
  const flow = flows.get(state);
  // The cookie ties the answer to the browser that asked, so nobody can slip their own sign-in to someone else.
  if (!flow || flow.provider !== provider || flow.expires < now || !cookie || cookie !== state) throw refused('state');
  flows.delete(state);
  const done = (sub: string) => ({ sub, userId: flow.userId, join: flow.join });
  if (provider === 'steam') return done(await steamId(query, `${flow.redirect}?state=${state}`));
  const p = PROVIDERS[provider], { id, secret } = env(provider);
  const r = await fetch(p.token, {
    method: 'POST', headers: { accept: 'application/json' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'authorization_code', code, redirect_uri: flow.redirect, code_verifier: flow.verifier }),
  });
  const token = await r.json() as { id_token?: string; access_token?: string };
  let sub: unknown;
  if (p.user) {
    if (!token.access_token) throw refused('token');
    const who = await fetch(p.user, { headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/json', 'user-agent': 'McServer' } });
    sub = (await who.json() as { id?: unknown }).id;
  } else {
    if (!token.id_token) throw refused('token');
    // Straight from Google over TLS, so the signature needs no second check (OpenID Connect Core 3.1.3.7).
    const claims = JSON.parse(Buffer.from(token.id_token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    if (claims.aud !== id || claims.nonce !== flow.nonce || !(claims.exp * 1000 > now)
      || !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)) throw refused('claims');
    sub = claims.sub;
  }
  if (!sub) throw refused('user');
  return done(String(sub));
}

/** OpenID 2.0: whose SteamID Steam vouches for. Everything the browser brought is confirmed with Steam itself. */
async function steamId(query: Record<string, unknown>, returnTo: string) {
  const get = Object.fromEntries(Object.entries(query).filter(([k, v]) => k.startsWith('openid.') && typeof v === 'string')) as Record<string, string>;
  const id = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(get['openid.claimed_id'] ?? '')?.[1];
  const signed = (get['openid.signed'] ?? '').split(',');
  if (!id || get['openid.identity'] !== get['openid.claimed_id'] || get['openid.op_endpoint'] !== STEAM || get['openid.return_to'] !== returnTo
    || !['claimed_id', 'identity', 'return_to', 'response_nonce'].every((f) => signed.includes(f))) throw refused('assertion');
  const r = await fetch(STEAM, { method: 'POST', body: new URLSearchParams({ ...get, 'openid.mode': 'check_authentication' }) });
  if (!/^is_valid:true$/m.test(await r.text())) throw refused('not valid');
  return id;
}
