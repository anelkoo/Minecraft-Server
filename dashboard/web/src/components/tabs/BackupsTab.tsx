import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ActButton, confirm } from '@/components/bits'
import { Empty, List, Row } from '@/components/tabs/PlayersTab'
import { act, api, type Server } from '@/lib/api'

type Backup = { file: string; time: number; size: number }
const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`)

export function BackupsTab({ w }: { w: Server }) {
  const [list, setList] = useState<Backup[] | null>(null)
  const load = useCallback(() => api<Backup[]>(`/api/servers/${w.id}/backups`).catch(() => []).then(setList), [w.id])
  useEffect(() => { load() }, [load, w.backups])
  const later = () => setTimeout(load, 3000) // backups run in the background

  async function restore(file: string) {
    if (w.status !== 'stopped') return toast.error('Stoppe den Server zuerst, dann kannst du ein Backup wiederherstellen.')
    if (!await confirm({ title: 'Backup wiederherstellen?', text: 'Der Server wird auf diesen Stand zurückgesetzt. Der aktuelle Stand wird vorher als Backup gesichert.', ok: 'Wiederherstellen' })) return
    await act(() => api(`/api/servers/${w.id}/backups/${file}/restore`, { body: {} }), 'Wird wiederhergestellt').then(later)
  }
  async function remove(file: string) {
    if (!await confirm({ title: 'Backup löschen?', text: 'Das Backup wird endgültig gelöscht.', ok: 'Löschen', danger: true })) return
    await act(() => api(`/api/servers/${w.id}/backups/${file}`, { method: 'DELETE' }), 'Gelöscht').then(load)
  }

  return <>
    <p className="mb-3 text-[13px] text-muted-foreground">Automatisch beim Stoppen und alle 6 Stunden, solange der Server läuft. Die letzten 10 bleiben erhalten, im Ordner <code className="font-mono">backups/</code>.</p>
    <ActButton run={() => act(() => api(`/api/servers/${w.id}/backups`, { body: {} }), 'Backup läuft').then(later)}>Backup jetzt</ActButton>
    <List className="mt-3.5">
      {list?.map(b => <Row key={b.file}>
        <span className="flex-1 py-2">{new Date(b.time).toLocaleString('de-DE')}<span className="block text-[13px] text-muted-foreground">{size(b.size)}</span></span>
        <ActButton size="sm" variant="outline" run={() => restore(b.file)}>Wiederherstellen</ActButton>
        <ActButton size="sm" variant="destructive" run={() => remove(b.file)}>Löschen</ActButton>
      </Row>)}
      {list && !list.length && <Empty>Noch keine Backups</Empty>}
      {!list && <Empty>Lade …</Empty>}
    </List>
  </>
}
