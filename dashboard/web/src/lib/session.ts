// Who is signed in. Signing in or out reloads the page, so nothing of the other user stays in memory.
import { createContext, useContext } from 'react'
import { toast } from 'sonner'
import { api } from './api.ts'
import { lang, setLang, t, tr } from './i18n.ts'
import { calmCookie, setCalm } from './calm.ts'

export type Me = { name: string; isAdmin: boolean; microsoftLinked: boolean; prefs: { lang?: 'de' | 'en'; calm?: boolean } }
/** microsoft: whether "sign in with Microsoft" is set up on this dashboard. */
export type Session = { setup: boolean; microsoft: boolean; user: Me | null }

export const MeContext = createContext<Me>({ name: '', isAdmin: false, microsoftLinked: false, prefs: {} })
export const useMe = () => useContext(MeContext)
export const MicrosoftContext = createContext(false)

/** What a Microsoft sign-in ended with, handed back as ?ms=… */
export const MS_OUTCOME = (): Record<string, string> => ({
  failed: t('Die Anmeldung mit Microsoft hat nicht geklappt.'),
  unknown: t('Dieses Microsoft-Konto ist mit keinem Nutzer verknüpft. Melde dich mit Name und Passwort an und verknüpfe es.'),
  taken: t('Dieses Microsoft-Konto gehört schon zu einem anderen Nutzer'),
  linked: t('Microsoft-Konto verknüpft'),
})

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
