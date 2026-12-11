// "Sign in with Microsoft": OpenID Connect with the code flow. Only there when MS_CLIENT_ID and
// MS_CLIENT_SECRET are set, and only for accounts someone has linked to a dashboard user before.
import { createHash, randomBytes } from 'node:crypto';

const PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad'; // the tenant of all private Microsoft accounts
const env = () => ({ id: process.env.MS_CLIENT_ID?.trim() ?? '', secret: process.env.MS_CLIENT_SECRET?.trim() ?? '', tenant: process.env.MS_TENANT?.trim() || 'consumers' });
export const configured = () => !!(env().id && env().secret);
const endpoint = (name: string) => `https://login.microsoftonline.com/${env().tenant}/oauth2/v2.0/${name}`;
// Only for the server log; the page just learns that it did not work.
const refused = (why: string) => new Error(why);
const random = () => randomBytes(32).toString('base64url');

type Flow = { nonce: string; verifier: string; redirect: string; userId?: string; expires: number };
const flows = new Map<string, Flow>(); // by state, kept for ten minutes

/** `userId`: a signed-in user who links their account; without it this is a sign-in. */
export function begin(redirect: string, userId?: string, now = Date.now()) {
  for (const [state, f] of flows) if (f.expires < now || flows.size > 500) flows.delete(state);
  const state = random(), flow: Flow = { nonce: random(), verifier: random(), redirect, userId, expires: now + 10 * 60_000 };
  flows.set(state, flow);
  const url = `${endpoint('authorize')}?${new URLSearchParams({
    client_id: env().id, response_type: 'code', response_mode: 'query', scope: 'openid', redirect_uri: redirect, state, nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
  })}`;
  return { state, url };
}

/** Takes the answer of Microsoft; returns who signed in there and what the flow was for. */
export async function finish(state: string, cookie: string | undefined, code: string, now = Date.now()) {
  const flow = flows.get(state);
  // The cookie ties the answer to the browser that asked, so nobody can slip their own sign-in to someone else.
  if (!flow || flow.expires < now || !cookie || cookie !== state) throw refused('state');
  flows.delete(state);
  const { id, secret, tenant } = env();
  const r = await fetch(endpoint('token'), {
    method: 'POST',
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'authorization_code', code, redirect_uri: flow.redirect, code_verifier: flow.verifier }),
  });
  const { id_token } = await r.json() as { id_token?: string };
  if (!id_token) throw refused('token');
  // Straight from Microsoft over TLS, so the signature needs no second check (OpenID Connect Core 3.1.3.7).
  const claims = JSON.parse(Buffer.from(id_token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  const wantTenant = tenant === 'consumers' ? PERSONAL : /^[0-9a-f-]{36}$/i.test(tenant) ? tenant : undefined;
  if (claims.aud !== id || claims.nonce !== flow.nonce || !(claims.exp * 1000 > now) || !claims.sub
    || claims.iss !== `https://login.microsoftonline.com/${claims.tid}/v2.0` || (wantTenant && claims.tid !== wantTenant)) throw refused('claims');
  return { sub: String(claims.sub), userId: flow.userId };
}
