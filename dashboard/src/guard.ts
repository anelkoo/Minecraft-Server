// The dashboard controls Docker and has no login. Listening on 127.0.0.1 does not stop a web page
// open in the same browser from talking to it, so every request has to name this machine.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** `host`: a foreign name pointing at 127.0.0.1 (DNS rebinding). `origin`: a foreign page calling us. Scripts send no Origin. */
export function allowed(headers: { host?: string; origin?: string }) {
  const { host = '', origin } = headers;
  return LOCAL.test(host) && (origin === undefined || origin === `http://${host}`);
}
