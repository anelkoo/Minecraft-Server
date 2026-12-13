// The browser side of passkeys (WebAuthn): get a challenge, let the device sign it, send the answer back.
import { api } from './api.ts'

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

/** WebAuthn needs HTTPS or localhost, and never works on a bare IP address. */
export const passkeysWork = () => !!window.PublicKeyCredential && !/^[\d.]+$|:/.test(location.hostname)

export async function addPasskey(user: string, name: string) {
  const o = await api<{ challenge: string; userId: string }>('/api/me/passkeys/options', { method: 'POST' })
  const credential = await navigator.credentials.create({ publicKey: {
    challenge: bytes(o.challenge), rp: { name: 'McServer' }, user: { id: bytes(o.userId), name: user, displayName: user },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, attestation: 'none',
  } }) as PublicKeyCredential
  const r = credential.response as AuthenticatorAttestationResponse
  await api('/api/me/passkeys', { body: { name, id: b64(credential.rawId), publicKey: b64(r.getPublicKey()!), authenticatorData: b64(r.getAuthenticatorData()), clientDataJSON: b64(r.clientDataJSON) } })
}

export async function signInWithPasskey() {
  const o = await api<{ challenge: string }>('/api/passkey/options', { method: 'POST' })
  const credential = await navigator.credentials.get({ publicKey: { challenge: bytes(o.challenge), userVerification: 'required' } }) as PublicKeyCredential
  const r = credential.response as AuthenticatorAssertionResponse
  await api('/api/passkey/login', { body: { id: b64(credential.rawId), authenticatorData: b64(r.authenticatorData), clientDataJSON: b64(r.clientDataJSON), signature: b64(r.signature) } })
}
