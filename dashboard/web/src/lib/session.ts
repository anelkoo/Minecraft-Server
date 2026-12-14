// Who is signed in. Signing in or out reloads the page, so nothing of the other user stays in memory.
import { createContext, useContext } from 'react'
import { toast } from 'sonner'
import { api } from './api.ts'
import { lang, setLang, t, tr } from './i18n.ts'
import { calmCookie, setCalm } from './calm.ts'

export type Passkey = { id: string; name: string; created: number; rpId: string }
export type Me = { name: string; isAdmin: boolean; logins: string[]; hasPassword: boolean; passkeys: Passkey[]; totp: boolean; prefs: { lang?: 'de' | 'en'; calm?: boolean } }
/** A service one can sign in with that is set up on this dashboard. */
export type Provider = { id: string; name: string }
export type Session = { setup: boolean; providers: Provider[]; user: Me | null }

export const MeContext = createContext<Me>({ name: '', isAdmin: false, logins: [], hasPassword: true, passkeys: [], totp: false, prefs: {} })
export const useMe = () => useContext(MeContext)
export const ProvidersContext = createContext<Provider[]>([])

/** What a sign-in with one of them ended with, handed back as ?login=…&with=… */
export const loginOutcome = (outcome: string, name: string) => ({
  failed: t('Die Anmeldung mit {name} hat nicht geklappt.', { name }),
  unknown: t('Dieses {name}-Konto ist mit keinem Nutzer verknüpft. Melde dich mit Name und Passwort an und verknüpfe es.', { name }),
  taken: t('Dieses {name}-Konto gehört schon zu einem anderen Nutzer', { name }),
  linked: t('{name}-Konto verknüpft', { name }),
  refused: t('Dieser Einladungslink ist ungültig oder abgelaufen, oder der Name ist schon vergeben.'),
} as Record<string, string>)[outcome] ?? ''

const savePrefs = (prefs: Me['prefs']) => api('/api/me/prefs', { body: prefs }).catch(() => {})

/** The account's language and view win over this browser's; an account without them takes them over. */
export function applyPrefs({ prefs }: Me) {
  const calm = calmCookie() === '1'
  if (prefs.calm !== undefined) setCalm(prefs.calm)
  if (prefs.lang && prefs.lang !== lang) setLang(prefs.lang)
  if (prefs.calm === undefined || !prefs.lang) savePrefs({ calm: prefs.calm ?? calm, lang: prefs.lang ?? lang })
}
export async function chooseLang(l: 'de' | 'en') {
  setLang(l)
  await savePrefs({ lang: l })
}
export async function toggleCalm(calm: boolean) {
  setCalm(calm)
  await savePrefs({ calm })
  location.reload()
}

export async function signOut() {
  try { await api('/api/logout', { method: 'POST' }); location.reload() }
  catch (e) { toast.error(tr((e as Error).message)) }
}
