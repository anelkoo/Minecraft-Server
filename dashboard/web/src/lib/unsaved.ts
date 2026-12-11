// One flag for "the open form has changes". Every way out asks first.
import { confirm } from '@/components/bits'
import { t } from '@/lib/i18n'

export const unsaved = { dirty: false }
export async function leave() {
  if (unsaved.dirty && !await confirm({ title: t('Änderungen verwerfen?'), text: t('Du hast ungespeicherte Änderungen. Wenn du weitergehst, sind sie weg.'), ok: t('Verwerfen'), danger: true })) return false
  unsaved.dirty = false
  return true
}
addEventListener('beforeunload', e => { if (unsaved.dirty) e.preventDefault() })
// Registered on import, so it runs before the router's listeners and can hold them back.
addEventListener('hashchange', async e => {
  if (!unsaved.dirty) return
  e.stopImmediatePropagation()
  const to = location.hash
  history.replaceState(null, '', new URL(e.oldURL).hash || '#/')
  if (await leave()) location.hash = to
})
