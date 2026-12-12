// Admins only: users and roles. Who has which role is set per server, in its settings.
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, confirm } from '@/components/bits'
import { act, api, copy, type Area, type Server } from '@/lib/api'
import { t, tr } from '@/lib/i18n'
import { useMe } from '@/lib/session'

type Level = 'read' | 'write'
type Role = { id: string; name: string; rights: Partial<Record<Area, Level>> }
const PROVIDER_NAMES: Record<string, string> = { google: 'Google', github: 'GitHub', discord: 'Discord' }
type Directory = { users: { id: string; name: string; isAdmin: boolean; logins: string[] }[]; roles: Role[]; grants: { userId: string; serverId: string; roleId: string }[] }

const AREA_NAMES = (): Record<Area, string> => ({
  status: t('Übersicht und Status'), power: t('Starten und Stoppen'), console: t('Konsole'), logs: t('Logs'), players: t('Spieler'),
  mods: t('Mods und Plugins'), backups: t('Backups'), settings: t('Einstellungen'), files: t('Dateien'),
})
// Changing these means practically full control over the server.
const FULL_CONTROL: Area[] = ['console', 'mods', 'files']

function useDirectory() {
  const [data, setData] = useState<Directory | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => api<Directory>('/api/users').then(setData, e => setError(tr(e.message))), [])
  useEffect(() => { load() }, [load])
  /** Runs a change, then reads the list again. */
  const change = async (fn: () => Promise<unknown>, done: string) => { const ok = await act(fn, done); await load(); return ok }
  return { data, error, change }
}

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="grid content-start gap-4 rounded-xl border bg-card p-4 sm:p-5">
    <h2 className="font-semibold">{title}</h2>{children}
  </section>
)

export function UsersPage() {
  const me = useMe()
  const { data, error, change } = useDirectory()

  async function resetPassword(u: Directory['users'][number]) {
    let password = ''
    if (!await confirm({ title: t('Neues Passwort für {name}', u), text: t('Der Nutzer wird überall abgemeldet.'), ok: t('Passwort setzen'), input: { label: t('Neues Passwort'), type: 'password', onChange: v => { password = v } } })) return
    await change(() => api(`/api/users/${u.id}/password`, { body: { password } }), t('Passwort geändert'))
  }
  async function remove(u: Directory['users'][number]) {
    if (!await confirm({ title: t('„{name}“ löschen?', u), text: t('Das Konto und seine Rechte werden entfernt.'), ok: t('Löschen'), danger: true })) return
    await change(() => api(`/api/users/${u.id}`, { method: 'DELETE' }), t('Gelöscht'))
  }
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    if (await change(() => api('/api/users', { body: { name: f.get('name'), password: f.get('password'), isAdmin: f.has('isAdmin') } }), t('Nutzer angelegt'))) form.reset()
  }

  if (error) return <p role="alert" className="text-destructive">{error}</p>
  if (!data) return <p className="text-muted-foreground">{t('Lade …')}</p>
  return <>
    <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-[26px]">{t('Nutzer und Rollen')}</h1>
    <div className="grid gap-6">
      <RemoteAccess />
      <Card title={t('Nutzer')}>
        <ul className="divide-y rounded-lg border">
          {data.users.map(u => <li key={u.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1 basis-32 break-all">{u.name}</span>
            <Label className="min-h-11 font-normal"><Checkbox checked={u.isAdmin} onCheckedChange={on => change(async () => {
              await api(`/api/users/${u.id}`, { method: 'PATCH', body: { isAdmin: on === true } })
              if (u.name === me.name) location.reload()
            }, t('Gespeichert'))} />Admin</Label>
            {u.logins.map(p => <ActButton key={p} variant="outline" size="sm" run={() => change(() => api(`/api/users/${u.id}/logins/${p}`, { method: 'DELETE' }), t('Gespeichert'))}>{t('{name} lösen', { name: PROVIDER_NAMES[p] ?? p })}</ActButton>)}
            <Button variant="outline" size="sm" onClick={() => resetPassword(u)}>{t('Passwort zurücksetzen')}</Button>
            {u.name !== me.name && <ActButton variant="destructive" size="sm" run={() => remove(u)}>{t('Löschen')}</ActButton>}
          </li>)}
        </ul>
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <Label className="grid gap-1.5">{t('Name')}<Input name="name" required maxLength={32} autoComplete="off" autoCapitalize="none" /></Label>
          <Label className="grid gap-1.5">{t('Passwort')}<Input name="password" type="password" required minLength={8} autoComplete="new-password" /></Label>
          <Label className="min-h-9 font-normal"><Checkbox name="isAdmin" />Admin</Label>
          <Button type="submit">{t('Nutzer anlegen')}</Button>
        </form>
        <p className="text-[13px] text-muted-foreground">{t('Admins dürfen alles. Für alle anderen legst du in den Einstellungen eines Servers unter „Zugriff“ die Rolle fest.')}</p>
      </Card>
      <Card title={t('Rollen')}>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {[...data.roles, null].map(role => <RoleForm key={role ? role.id + JSON.stringify(role) : 'new' + data.roles.length} role={role} change={change} />)}
        </div>
      </Card>
    </div>
  </>
}

type Remote = { status: 'off' | 'starting' | 'on' | 'error'; url?: string; error?: string; permanent: boolean }

function RemoteAccess() {
  const [remote, setRemote] = useState<Remote | null>(null)
  const load = useCallback(() => api<Remote>('/api/remote').then(setRemote, () => {}), [])
  useEffect(() => {
    load()
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [load])
  const set = async (on: boolean) => {
    if (on && !await confirm({ title: t('Dashboard ins Internet stellen?'), text: t('Wer die Adresse kennt, sieht die Anmeldeseite. Nimm lange, eigene Passwörter für alle Konten.'), ok: t('Einschalten') })) return
    if (!on && remote?.url && new URL(remote.url).host === location.host
      && !await confirm({ title: t('Zugriff ausschalten?'), text: t('Du bist gerade selbst darüber verbunden und fliegst raus.'), ok: t('Ausschalten'), danger: true })) return
    await act(() => api('/api/remote', { body: { on } }))
    await load()
  }
  return <Card title={t('Zugriff von außen')}>
    <p className="text-[13px] text-muted-foreground">{t('Ein Cloudflare-Tunnel macht das Dashboard über HTTPS erreichbar, ohne Portfreigabe am Router.')} {remote && !remote.permanent && t('Die Adresse ist bei jedem Einschalten und Neustart eine andere. Cloudflare gibt dafür keine Garantie.')}</p>
    {!remote ? <p className="text-muted-foreground">{t('Lade …')}</p> : <>
      <p role="status" className="text-sm">
        {remote.status === 'on' ? t('An') : remote.status === 'starting' ? t('Startet …') : remote.status === 'error' ? t('Fehler') : t('Aus')}
        {remote.error && <span className="block text-destructive">{tr(remote.error)}</span>}
      </p>
      {remote.url && <div className="flex flex-wrap items-center gap-3">
        <a className="min-w-0 font-mono text-sm break-all text-primary hover:underline" href={remote.url} target="_blank" rel="noreferrer">{remote.url}</a>
        <Button variant="outline" size="sm" onClick={() => copy(remote.url!)}>{t('Kopieren')}</Button>
      </div>}
      <div className="flex gap-2">
        {remote.status === 'on' || remote.status === 'starting'
          ? <ActButton variant="outline" size="sm" run={() => set(false)}>{t('Ausschalten')}</ActButton>
          : <ActButton size="sm" run={() => set(true)}>{t('Einschalten')}</ActButton>}
      </div>
    </>}
  </Card>
}

function RoleForm({ role, change }: { role: Role | null; change: (fn: () => Promise<unknown>, done: string) => Promise<boolean> }) {
  const [name, setName] = useState(role?.name ?? '')
  const [rights, setRights] = useState<Role['rights']>(role?.rights ?? {})
  const set = (area: Area, level?: Level) => setRights(r => ({ ...r, [area]: level }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    await change(() => api(role ? `/api/roles/${role.id}` : '/api/roles', { method: role ? 'PUT' : 'POST', body: { name, rights } }), t('Gespeichert'))
  }
  async function remove() {
    if (!await confirm({ title: t('„{name}“ löschen?', { name: role!.name }), text: t('Alle, die diese Rolle haben, verlieren den Zugriff auf die betroffenen Server.'), ok: t('Löschen'), danger: true })) return
    await change(() => api(`/api/roles/${role!.id}`, { method: 'DELETE' }), t('Gelöscht'))
  }

  return <form onSubmit={save} className="grid gap-3 rounded-lg border p-3">
    <Input value={name} onChange={e => setName(e.target.value)} required maxLength={40} aria-label={t('Name der Rolle')} placeholder={role ? '' : t('Neue Rolle')} />
    <table className="w-full text-sm">
      <thead><tr className="text-[13px] text-muted-foreground">
        <th className="text-left font-normal">{t('Bereich')}</th><th className="w-16 font-normal">{t('lesen')}</th><th className="w-16 font-normal">{t('ändern')}</th>
      </tr></thead>
      <tbody>{Object.entries(AREA_NAMES()).map(([key, label]) => {
        const area = key as Area, level = rights[area]
        return <tr key={area} className="border-t">
          <td className="py-1">{label}{FULL_CONTROL.includes(area) && <span className="text-amber" title={t('Ändern heißt hier praktisch volle Kontrolle über den Server.')}> *</span>}</td>
          <td className="text-center"><label className="flex min-h-9 items-center justify-center"><Checkbox checked={!!level} aria-label={`${label}: ${t('lesen')}`} onCheckedChange={on => set(area, on === true ? 'read' : undefined)} /></label></td>
          {/* Changing includes reading; the status area has nothing to change. */}
          <td className="text-center">{area !== 'status' && <label className="flex min-h-9 items-center justify-center"><Checkbox checked={level === 'write'} aria-label={`${label}: ${t('ändern')}`} onCheckedChange={on => set(area, on === true ? 'write' : 'read')} /></label>}</td>
        </tr>
      })}</tbody>
    </table>
    <p className="text-[13px] text-muted-foreground"><span className="text-amber">*</span> {t('Ändern heißt hier praktisch volle Kontrolle über den Server.')}</p>
    <div className="flex justify-between gap-2">
      <Button type="submit" size="sm">{role ? t('Speichern') : t('Rolle anlegen')}</Button>
      {role && <ActButton variant="destructive" size="sm" run={remove}>{t('Löschen')}</ActButton>}
    </div>
  </form>
}

/** In a server's settings: who may do what here. */
export function Access({ w }: { w: Server }) {
  const { data, error, change } = useDirectory()
  const others = data?.users.filter(u => !u.isAdmin)
  return <Card title={t('Zugriff')}>
    {error ? <p role="alert" className="text-destructive">{error}</p>
      : !others ? <p className="text-muted-foreground">{t('Lade …')}</p>
      : !others.length ? <p className="text-[13px] text-muted-foreground">{t('Außer Admins gibt es noch keine Nutzer.')} <a className="text-primary hover:underline" href="#/users">{t('Nutzer anlegen')}</a></p>
      : <ul className="divide-y rounded-lg border">
        {others.map(u => <li key={u.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <span className="min-w-0 flex-1 break-all">{u.name}</span>
          <NativeSelect aria-label={t('Rolle von {name}', u)} value={data!.grants.find(g => g.userId === u.id && g.serverId === w.id)?.roleId ?? ''}
            onChange={e => change(() => api(`/api/servers/${w.id}/access`, { method: 'PUT', body: { userId: u.id, roleId: e.target.value || null } }), t('Gespeichert'))}>
            <NativeSelectOption value="">{t('Kein Zugriff')}</NativeSelectOption>
            {data!.roles.map(r => <NativeSelectOption key={r.id} value={r.id}>{r.name}</NativeSelectOption>)}
          </NativeSelect>
        </li>)}
      </ul>}
  </Card>
}
