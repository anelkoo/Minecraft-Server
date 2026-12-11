// Who is signed in. Signing in or out reloads the page, so nothing of the other user stays in memory.
import { createContext, useContext } from 'react'
import { toast } from 'sonner'
import { api } from './api.ts'
import { lang, setLang, tr } from './i18n.ts'
import { calmCookie, setCalm } from './calm.ts'

export type Me = { name: string; isAdmin: boolean; prefs: { lang?: 'de' | 'en'; calm?: boolean } }
export type Session = { setup: boolean; user: Me | null }

export const MeContext = createContext<Me>({ name: '', isAdmin: false, prefs: {} })
export const useMe = () => useContext(MeContext)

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
