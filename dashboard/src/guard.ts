// The dashboard controls Docker. Listening on 127.0.0.1 does not stop a web page open in the same
// browser from talking to it, so every request has to name this machine, or the tunnel while it is on.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
export const isLocal = (host = '') => LOCAL.test(host);

const names = (list = '') => list.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const LISTED = names(process.env.ALLOWED_HOSTS); // opt-in: further names or IPs this dashboard answers to, without port

const url = (value: string) => (URL.canParse(value) ? new URL(value) : undefined);

/** `host`: a foreign name pointing at 127.0.0.1 (DNS rebinding). `origin`: a foreign page calling us. Scripts send no Origin. */
export function allowed(headers: { host?: string; origin?: string }, publicHost?: string, listed = LISTED) {
  const { host = '', origin } = headers;
  const isListed = (value: string) => listed.includes(url(value)?.hostname ?? '');
  if (isLocal(host)) return origin === undefined || origin === `http://${host}` || isListed(origin); // listed: a proxy that rewrites Host
  if (isListed(`http://${host}`)) return origin === undefined || origin === `http://${host}` || origin === `https://${host}`;
  return !!publicHost && host === publicHost && (origin === undefined || origin === `https://${host}`);
}
