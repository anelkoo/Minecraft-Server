// The dashboard controls Docker. Listening on 127.0.0.1 does not stop a web page open in the same
// browser from talking to it, so every request has to name this machine, or the tunnel while it is on.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
export const isLocal = (host = '') => LOCAL.test(host);

/** `host`: a foreign name pointing at 127.0.0.1 (DNS rebinding). `origin`: a foreign page calling us. Scripts send no Origin. */
export function allowed(headers: { host?: string; origin?: string }, publicHost?: string) {
  const { host = '', origin } = headers;
  if (isLocal(host)) return origin === undefined || origin === `http://${host}`;
  return !!publicHost && host === publicHost && (origin === undefined || origin === `https://${host}`);
}
