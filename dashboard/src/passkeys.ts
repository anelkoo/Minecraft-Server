// Passkeys (WebAuthn) as an extra way into an existing account. No attestation: the browser hands us the
// public key, we only check that later sign-ins are signed with it, for this site and with the user verified.
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { accounts, addPasskey, passkeyName } from './accounts.ts';

const refused = () => Object.assign(new Error('Das hat mit dem Passkey nicht geklappt'), { status: 400 });
const challenges = new Map<string, { userId?: string; expires: number }>(); // single use

function challenge(userId?: string, now = Date.now()) {
  for (const [c, v] of challenges) if (v.expires < now || challenges.size > 500) challenges.delete(c);
  const value = randomBytes(32).toString('base64url');
  challenges.set(value, { userId, expires: now + 5 * 60_000 });
  return value;
}
const bytes = (v: unknown) => Buffer.from(typeof v === 'string' ? v.slice(0, 4000) : '', 'base64url');
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest();

/** Checks what the browser signed against: our challenge, this origin, this site, user present and verified. */
function check(body: any, type: 'webauthn.create' | 'webauthn.get', origin: string | undefined, userId?: string) {
  const clientData = bytes(body?.clientDataJSON), authData = bytes(body?.authenticatorData);
  let client: { type?: string; challenge?: string; origin?: string };
  try { client = JSON.parse(clientData.toString('utf8')); } catch { throw refused(); }
  const issued = challenges.get(client.challenge ?? '');
  challenges.delete(client.challenge ?? '');
  if (!issued || issued.expires < Date.now() || issued.userId !== userId) throw refused();
  if (client.type !== type || !origin || client.origin !== origin) throw refused();
  const rpId = new URL(origin).hostname;
  if (authData.length < 37 || !authData.subarray(0, 32).equals(sha(rpId)) || (authData[32] & 5) !== 5) throw refused();
  return { clientData, authData, rpId, challenge: client.challenge! };
}

export const registerOptions = (userId: string) => ({ challenge: challenge(userId), userId: Buffer.from(userId).toString('base64url') });
export function register(userId: string, body: any, origin: string | undefined) {
  const { rpId } = check(body, 'webauthn.create', origin, userId);
  const id = bytes(body?.id), publicKey = bytes(body?.publicKey);
  let kind: string | undefined;
  try { kind = createPublicKey({ key: publicKey, format: 'der', type: 'spki' }).asymmetricKeyType; } catch { /* not a key */ }
  if ((kind !== 'ec' && kind !== 'rsa') || id.length < 16) throw refused();
  addPasskey(userId, { id: id.toString('base64url'), publicKey: publicKey.toString('base64url'), rpId, created: Date.now(), name: passkeyName(body?.name) });
}

export const loginOptions = () => ({ challenge: challenge() });
/** `expected`: the challenge this browser was given (from its cookie). Returns whose passkey signed it. */
export function login(body: any, origin: string | undefined, expected: string | undefined) {
  const { clientData, authData, rpId, challenge: signed } = check(body, 'webauthn.get', origin);
  const id = bytes(body?.id).toString('base64url');
  const user = accounts().users.find((u) => u.passkeys?.some((k) => k.id === id && k.rpId === rpId));
  const key = user?.passkeys!.find((k) => k.id === id);
  if (!user || !key || signed !== expected) throw refused();
  const publicKey = createPublicKey({ key: bytes(key.publicKey), format: 'der', type: 'spki' });
  if (!verify('sha256', Buffer.concat([authData, sha(clientData)]), publicKey, bytes(body?.signature))) throw refused();
  return user;
}
