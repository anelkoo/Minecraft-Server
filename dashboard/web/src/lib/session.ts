// Who is signed in. Signing in or out reloads the page, so nothing of the other user stays in memory.
import { toast } from 'sonner'
import { api } from './api.ts'
import { tr } from './i18n.ts'

export type Me = { name: string; isAdmin: boolean; prefs: { lang?: 'de' | 'en'; calm?: boolean } }
export type Session = { setup: boolean; user: Me | null }

export async function signOut() {
  try { await api('/api/logout', { method: 'POST' }); location.reload() }
  catch (e) { toast.error(tr((e as Error).message)) }
}
