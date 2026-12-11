import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelectOption } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { ActButton, confirm } from '@/components/bits'
import { PlayerHead } from '@/components/PlayerHead'
import { Select } from '@/components/CreateServerDialog'
import { act, api, type Server } from '@/lib/api'
import { t, tr } from '@/lib/i18n'

type Players = { online: string[]; whitelist: string[]; ops: string[]; banned: string[] }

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
  useEffect(() => { load() }, [load, w.online]) // someone joined or left
  const name = useRef<HTMLInputElement>(null), action = useRef<HTMLSelectElement>(null)
  const running = w.status === 'running'

  // Files on disk update a moment after the command.
  // OP, kick and ban always ask first, from the list as from the form.
  async function player(a: string, n: string) {
    let reason = ''
    const why = { label: t('Grund (optional)'), onChange: (v: string) => { reason = v } }
    const ask = ({
      op: { title: t('{name} zum OP machen?', { name: n }), text: t('OP gibt volle Rechte inklusive aller Befehle. Nur an Leute geben, denen du vertraust.'), ok: t('Zum OP machen'), danger: true },
      deop: { title: t('{name} die OP-Rechte nehmen?', { name: n }), text: t('Danach sind nur noch normale Befehle möglich.'), ok: t('OP entfernen') },
      kick: { title: t('{name} kicken?', { name: n }), text: t('Der Spieler fliegt vom Server und kann sofort wieder beitreten.'), ok: t('Kicken'), input: why },
      ban: { title: t('{name} bannen?', { name: n }), text: t('Der Spieler fliegt vom Server und kommt erst nach dem Entbannen wieder rein.'), ok: t('Bannen'), danger: true, input: why },
    } as Record<string, Parameters<typeof confirm>[0]>)[a]
    if (ask && !await confirm(ask)) return false
    const ok = await act(() => api(`/api/servers/${w.id}/players`, { body: { action: a, name: n, reason } }), t('Erledigt'))
    setTimeout(load, 500)
    return ok
  }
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
    ? names.map(n => <Row key={n}><PlayerHead name={n} /><span className="min-w-0 flex-1 truncate">{n}</span>{remove && running && <ActButton size="sm" variant="outline" run={() => player(remove, n)}>{remove === 'pardon' ? t('Entbannen') : t('Entfernen')}</ActButton>}</Row>)
    : <Empty>{t('Niemand')}</Empty>
  const isOp = (n: string) => p.ops.some(o => o.toLowerCase() === n.toLowerCase())
  const actions = (n: string) => [
    ['kick', t('Kicken')], ['ban', t('Bannen')], isOp(n) ? ['deop', t('OP entfernen')] : ['op', t('Zum OP machen')],
  ]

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
    <div>
      <h3 className="mb-2 font-semibold">{t('Online ({n})', { n: p.online.length })}</h3>
      <List>
        {p.online.map(n => <Row key={n}>
          <PlayerHead name={n} />
          <span className="min-w-0 flex-1 truncate">{n}{isOp(n) && <span className="ml-2 text-xs text-muted-foreground">OP</span>}</span>
          <span className="hidden gap-2 sm:flex">{actions(n).map(([a, label]) => <ActButton key={a} size="sm" variant={a === 'ban' ? 'destructive' : 'outline'} run={() => player(a, n)}>{label}</ActButton>)}</span>
          {/* Phones get one menu instead of three buttons. */}
          <Select value="" aria-label={t('Aktionen für {name}', { name: n })} className="w-16 sm:hidden [&>select]:h-11 [&>select]:text-base" onChange={e => { if (e.target.value) player(e.target.value, n) }}>
            <NativeSelectOption value="">⋯</NativeSelectOption>
            {actions(n).map(([a, label]) => <NativeSelectOption key={a} value={a}>{label}</NativeSelectOption>)}
          </Select>
        </Row>)}
        {!p.online.length && <Empty>{t('Niemand')}</Empty>}
      </List>
    </div>
    <div className="grid gap-5 md:grid-cols-2">
      <div><h3 className="mb-2 font-semibold">Whitelist {w.settings.whitelist ? '' : t('(aus)')}</h3><List>{list(p.whitelist, 'whitelist remove')}</List></div>
    </div>
    <div className="grid gap-5 md:grid-cols-2">
      <div><h3 className="mb-2 font-semibold">{t('Operatoren')}</h3><List>{list(p.ops, 'deop')}</List></div>
      <div><h3 className="mb-2 font-semibold">{t('Gebannt')}</h3><List>{list(p.banned, 'pardon')}</List></div>
    </div>
  </div>
}
