import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ActButton, confirm } from '@/components/bits'
import { Empty, List, Row } from '@/components/tabs/PlayersTab'
import { act, api, keptText, type Server } from '@/lib/api'
import { locale, t } from '@/lib/i18n'

type Backup = { file: string; time: number; size: number }
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`)

export function BackupsTab({ w }: { w: Server }) {
  const [list, setList] = useState<Backup[] | null>(null)
  const load = useCallback(() => api<Backup[]>(`/api/servers/${w.id}/backups`).catch(() => []).then(setList), [w.id])
  useEffect(() => { load() }, [load, w.backups])
  const later = () => setTimeout(load, 3000) // backups run in the background

  async function restore(file: string) {
    if (w.status !== 'stopped') return toast.error(t('Stoppe den Server zuerst, dann kannst du ein Backup wiederherstellen.'))
    if (!await confirm({ title: t('Backup wiederherstellen?'), text: t('Der Server wird auf diesen Stand zurückgesetzt. Der aktuelle Stand wird vorher als Backup gesichert.'), ok: t('Wiederherstellen') })) return
    await act(() => api(`/api/servers/${w.id}/backups/${file}/restore`, { body: {} }), t('Wird wiederhergestellt')).then(later)
  }
  async function remove(file: string) {
    if (!await confirm({ title: t('Backup löschen?'), text: t('Das Backup wird endgültig gelöscht.'), ok: t('Löschen'), danger: true })) return
    await act(() => api(`/api/servers/${w.id}/backups/${file}`, { method: 'DELETE' }), t('Gelöscht')).then(load)
  }

  return <>
    <p className="mb-3 text-[13px] text-muted-foreground">{t('Automatisch beim Stoppen und alle 6 Stunden, solange der Server läuft. Im Ordner')} <code className="font-mono">backups/</code>: {keptText(w)}. {t('Ändern kannst du das in den Einstellungen.')}</p>
    <ActButton run={() => act(() => api(`/api/servers/${w.id}/backups`, { body: {} }), t('Backup läuft')).then(later)}>{t('Backup jetzt')}</ActButton>
    <List className="mt-3.5">
      {list?.map(b => <Row key={b.file}>
        <span className="flex-1 py-2">{new Date(b.time).toLocaleString(locale())}<span className="block text-[13px] text-muted-foreground">{size(b.size)}</span></span>
        <ActButton size="sm" variant="outline" run={() => restore(b.file)}>{t('Wiederherstellen')}</ActButton>
        <ActButton size="sm" variant="destructive" run={() => remove(b.file)}>{t('Löschen')}</ActButton>
      </Row>)}
      {list && !list.length && <Empty>{t('Noch keine Backups')}</Empty>}
      {!list && <Empty>{t('Lade …')}</Empty>}
    </List>
  </>
}
