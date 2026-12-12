// "Sign in with Google / GitHub / Discord": the OAuth 2 code flow. A provider is only there when its
// <NAME>_CLIENT_ID and <NAME>_CLIENT_SECRET are set, and only for accounts someone linked to a dashboard user before.
import { createHash, randomBytes } from 'node:crypto';

type Provider = { name: string; authorize: string; token: string; scope: string; extra?: Record<string, string>; user?: string };
// Without `user` the answer is an OpenID Connect ID token (Google); the others are asked who the access token belongs to.
const PROVIDERS: Record<string, Provider> = {
  google: { name: 'Google', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid', extra: { prompt: 'select_account' } },
  github: { name: 'GitHub', authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', scope: '', user: 'https://api.github.com/user' },
  discord: { name: 'Discord', authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', scope: 'identify', user: 'https://discord.com/api/users/@me' },
};
const env = (provider: string) => ({ id: process.env[`${provider.toUpperCase()}_CLIENT_ID`]?.trim() ?? '', secret: process.env[`${provider.toUpperCase()}_CLIENT_SECRET`]?.trim() ?? '' });
export const configured = (provider: string) => Object.hasOwn(PROVIDERS, provider) && !!(env(provider).id && env(provider).secret);
export const available = () => Object.keys(PROVIDERS).filter(configured).map((id) => ({ id, name: PROVIDERS[id].name }));
export const nameOf = (provider: string) => PROVIDERS[provider]?.name ?? provider;
// Only for the server log; the page just learns that it did not work.
const refused = (why: string) => new Error(why);
const random = () => randomBytes(32).toString('base64url');

type Flow = { provider: string; nonce: string; verifier: string; redirect: string; userId?: string; expires: number };
const flows = new Map<string, Flow>(); // by state, kept for ten minutes

/** `userId`: a signed-in user who links their account; without it this is a sign-in. */
export function begin(provider: string, redirect: string, userId?: string, now = Date.now()) {
  for (const [state, f] of flows) if (f.expires < now || flows.size > 500) flows.delete(state);
  const p = PROVIDERS[provider], state = random(), flow: Flow = { provider, nonce: random(), verifier: random(), redirect, userId, expires: now + 10 * 60_000 };
  flows.set(state, flow);
  const url = `${p.authorize}?${new URLSearchParams({
    client_id: env(provider).id, response_type: 'code', redirect_uri: redirect, scope: p.scope, state, ...p.extra,
    ...(p.user ? {} : { nonce: flow.nonce }),
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`;
  return { state, url };
}

/** Takes the answer of the provider; returns who signed in there and what the flow was for. */
export async function finish(provider: string, state: string, cookie: string | undefined, code: string, now = Date.now()) {
  const flow = flows.get(state);
  // The cookie ties the answer to the browser that asked, so nobody can slip their own sign-in to someone else.
  if (!flow || flow.provider !== provider || flow.expires < now || !cookie || cookie !== state) throw refused('state');
  flows.delete(state);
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
  return { sub: String(sub), userId: flow.userId };
}
