import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelectOption } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { ActButton } from '@/components/bits'
import { Select } from '@/components/CreateServerDialog'
import { act, api, type Server } from '@/lib/api'
import { t, tr } from '@/lib/i18n'

type Players = { online: string[]; whitelist: string[]; ops: string[] }

/** Bordered list, shared by several tabs. */
export const List = ({ children, className = '' }: { children: React.ReactNode; className?: string }) =>
  <ul className={`divide-y overflow-hidden rounded-xl border bg-card ${className}`}>{children}</ul>
export const Row = ({ children }: { children: React.ReactNode }) =>
  <li className="flex min-h-12 items-center gap-3 px-4">{children}</li>
export const Empty = ({ children }: { children: React.ReactNode }) =>
  <li className="flex min-h-12 items-center px-4 text-muted-foreground">{children}</li>

export function PlayersTab({ w }: { w: Server }) {
  const [p, setP] = useState<Players | { error: string } | null>(null)
  const load = useCallback(() => api<Players>(`/api/servers/${w.id}/players`).then(setP, e => setP({ error: tr(e.message) })), [w.id])
  useEffect(() => { load() }, [load])
  const name = useRef<HTMLInputElement>(null), action = useRef<HTMLSelectElement>(null)
  const running = w.status === 'running'

  // Files on disk update a moment after the command.
  const player = (a: string, n: string) => act(() => api(`/api/servers/${w.id}/players`, { body: { action: a, name: n } }), t('Erledigt')).then(ok => { setTimeout(load, 500); return ok })
  // On success the field is free for the next name; on failure the name stays to be corrected.
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const field = name.current!
    if (!await player(action.current!.value, field.value.trim())) return
    field.value = ''
    field.focus()
  }

  if (!p) return <p className="text-[13px] text-muted-foreground">{t('Lade …')}</p>
  if ('error' in p) return <p className="text-[13px] text-destructive">{p.error}</p>
  const list = (names: string[], remove?: string) => names.length
    ? names.map(n => <Row key={n}><span className="flex-1">{n}</span>{remove && running && <ActButton size="sm" variant="outline" run={() => player(remove, n)}>{t('Entfernen')}</ActButton>}</Row>)
    : <Empty>{t('Niemand')}</Empty>

  return <div className="grid gap-5">
    <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4.5 py-3.5">
      <div><p className="font-medium">Whitelist</p><p className="text-[13px] text-muted-foreground">{t('Nur eingetragene Spieler dürfen rein. Wirkt sofort.')}</p></div>
      <Switch aria-label="Whitelist" checked={w.settings.whitelist}
        onCheckedChange={on => act(() => api(`/api/servers/${w.id}`, { method: 'PATCH', body: { settings: { whitelist: on } } }), on ? t('Whitelist an') : t('Whitelist aus')).then(load)} />
    </div>
    {!running && <p className="rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-amber">{t('Starte den Server, um Spieler hinzuzufügen oder zu ändern.')}</p>}
    <form className="flex flex-wrap gap-2" onSubmit={submit}>
      <Input ref={name} placeholder={t('Minecraft-Name')} pattern="\w{3,16}" required aria-label={t('Minecraft-Name')} disabled={!running} className="h-9 min-w-48 flex-1" />
      <Select ref={action} aria-label={t('Aktion')} disabled={!running} className="w-auto [&>select]:h-9">
        {Object.entries({ 'whitelist add': t('Zur Whitelist'), op: t('Zum OP machen'), deop: t('OP entfernen'), kick: t('Kicken'), ban: t('Bannen'), pardon: t('Entbannen') })
          .map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}
      </Select>
      <Button type="submit" disabled={!running} className="h-9">{t('Ausführen')}</Button>
    </form>
    <div className="grid gap-5 md:grid-cols-2">
      <div><h3 className="mb-2 font-semibold">{t('Online ({n})', { n: p.online.length })}</h3><List>{list(p.online)}</List></div>
      <div><h3 className="mb-2 font-semibold">Whitelist {w.settings.whitelist ? '' : t('(aus)')}</h3><List>{list(p.whitelist, 'whitelist remove')}</List></div>
    </div>
    <div><h3 className="mb-2 font-semibold">{t('Operatoren')}</h3><List>{list(p.ops, 'deop')}</List></div>
  </div>
}
