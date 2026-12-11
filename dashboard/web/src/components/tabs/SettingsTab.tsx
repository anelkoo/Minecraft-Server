import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, confirm } from '@/components/bits'
import { Field, Select, loaderHint, loaderOptions } from '@/components/CreateServerDialog'
import { useMe } from '@/lib/session'
import { Access } from '@/components/UsersPage'
import { DIFFICULTIES, LOADERS, MODES, may, act, api, backupKeep, cmpVersion, loadVersions, loaderOf, showIncompatible, type Incompatible, type Loader, type Versions, type Server } from '@/lib/api'
import { locale, t } from '@/lib/i18n'
import { unsaved } from '@/lib/unsaved'

const Group = ({ legend, children, className = '' }: { legend: string; children: React.ReactNode; className?: string }) => (
  <fieldset className={`@container grid content-start gap-4 rounded-xl border bg-card px-5 pt-4 pb-5 ${className}`}>
    <legend className="-ml-1.5 px-1.5 font-semibold">{legend}</legend>{children}
  </fieldset>
)
const Check = ({ name, checked, children }: { name: string; checked: boolean; children: React.ReactNode }) =>
  <Label className="font-normal"><Checkbox name={name} defaultChecked={checked} />{children}</Label>

export function SettingsTab({ w }: { w: Server }) {
  const admin = useMe().isAdmin
  const [busy, setBusy] = useState(false)
  const s = w.settings
  const [rev, setRev] = useState(0) // bumped to throw the edits away
  const [dirty, setDirty] = useState(false)
  const [restart, setRestart] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const saved = useRef(new URLSearchParams())
  const read = () => new URLSearchParams(new FormData(form.current!) as unknown as Record<string, string>)
  const compare = () => {
    if (!form.current) return
    const now = read()
    const changed = [...new Set([...now.keys(), ...saved.current.keys()])].filter(k => now.get(k) !== saved.current.get(k))
    unsaved.dirty = changed.length > 0
    setDirty(changed.length > 0)
    setRestart(changed.some(k => !['name', 'address', 'backupKeep'].includes(k)))
  }
  const rebase = () => { if (form.current) { saved.current = read(); compare() } }
  // Checkboxes report their value one tick late, both for the snapshot and for a change.
  const later = () => setTimeout(compare)
  // key: the form picks up changes made elsewhere (e.g. whitelist on the players tab)
  const key = JSON.stringify(w.settings) + w.name + w.memory + w.port + rev
  useEffect(() => { const timer = setTimeout(rebase); return () => clearTimeout(timer) }, [key])
  useEffect(() => () => { unsaved.dirty = false }, [])

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body: Record<string, unknown> = {
      name: f.get('name'), port: f.get('port'), memory: `${f.get('memory')}G`, address: f.get('address'), backupKeep: Number(f.get('backupKeep')),
      settings: {
        mode: f.get('mode'), difficulty: f.get('difficulty'), maxPlayers: f.get('maxPlayers'), motd: f.get('motd'), seed: f.get('seed'),
        whitelist: f.has('whitelist'), pvp: f.has('pvp'), onlineMode: f.has('onlineMode'), properties: f.get('properties'),
      },
    }
    setBusy(true)
    const ok = await act(() => api(`/api/servers/${w.id}`, { method: 'PATCH', body }), w.status === 'stopped' ? t('Gespeichert') : t('Gespeichert. Neu starten, damit es wirkt.'))
    setBusy(false)
    if (ok) rebase()
    // Lowered limit: offer to clean up right away.
    const keep = body.backupKeep as number
    if (!ok || !keep || keep >= backupKeep(w) && backupKeep(w) || w.backups <= keep) return
    if (!await confirm({ title: t('Alte Backups jetzt löschen?'), text: w.backups - keep === 1 ? t('Ein älteres Backup ist mehr als eingestellt. Ohne Löschen jetzt passiert das beim nächsten Backup.') : t('{n} ältere Backups sind mehr als eingestellt. Ohne Löschen jetzt passiert das beim nächsten Backup.', { n: w.backups - keep }), ok: t('Jetzt löschen'), danger: true })) return
    await act(() => api(`/api/servers/${w.id}/backups/prune`, { body: {} }), t('Gelöscht'))
  }

  return <div className="grid max-w-2xl gap-8 lg:max-w-none">
    {/* Everything inside this frame belongs to the save button below; the boxes after it have their own. */}
    <form key={key} ref={form} onSubmit={save} onChange={later} onClick={later} aria-labelledby="settings-title" className="grid items-start gap-4 rounded-2xl border-2 p-3 sm:p-4 lg:grid-cols-2">
      <div className="col-span-full">
        <h2 id="settings-title" className="font-semibold">{t('Server-Einstellungen')}</h2>
        <p className="text-[13px] text-muted-foreground">{t('„Änderungen speichern“ speichert alles in diesem Rahmen. Änderungen wirken beim nächsten Start des Servers.')}</p>
      </div>
      <Group legend={t('Allgemein')}>
        <Field label={t('Name')}><Input name="name" defaultValue={w.name} maxLength={40} required /></Field>
        <Field label={t('RAM in GB')}><Input name="memory" type="number" min={1} max={64} step={1} required defaultValue={parseInt(w.memory)} /></Field>
        <Field label={t('Port')} hint={t('Wirkt beim nächsten Start. Der playit-Tunnel bleibt gleich.')}><Input name="port" type="number" min={1024} max={65535} step={1} required defaultValue={w.port} /></Field>
      </Group>
      <Group legend={t('Spiel')}>
        <div className="grid gap-3 @sm:grid-cols-2">
          <Field label={t('Spielmodus')}><Select name="mode" defaultValue={s.mode}>{Object.entries(MODES()).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</Select></Field>
          <Field label={t('Schwierigkeit')}><Select name="difficulty" defaultValue={s.difficulty}>{Object.entries(DIFFICULTIES()).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</Select></Field>
        </div>
        <div className="grid gap-3 @sm:grid-cols-2">
          <Field label={t('Max. Spieler')}><Input name="maxPlayers" type="number" min={1} max={100} defaultValue={s.maxPlayers} /></Field>
          <Field label={t('Beschreibung (MOTD)')}><Input name="motd" defaultValue={s.motd} maxLength={60} /></Field>
        </div>
        <Field label={t('Seed')} hint={t('Wirkt nur, solange der Server noch nie gestartet wurde.')}><Input name="seed" defaultValue={s.seed} maxLength={40} /></Field>
        <Check name="pvp" checked={s.pvp}>PvP</Check>
      </Group>
      <Group legend={t('Zugang')}>
        <Check name="whitelist" checked={s.whitelist}>{t('Whitelist (nur eingetragene Spieler)')}</Check>
        <Check name="onlineMode" checked={s.onlineMode}>{t('Nur gekaufte Accounts (online-mode)')}</Check>
        <Field label={t('Adresse für Freunde')} hint={t('Wird mit playit.gg automatisch gefüllt. Hat das nicht geklappt, leg auf playit.gg einen Minecraft-Java-Tunnel zu {ip} Port 25565 an und trag die Adresse hier ein. LAN-Port: {port}.', { ip: w.lanIp, port: w.port })}>
          <Input name="address" defaultValue={w.address} placeholder={t('z.B. abc-xyz.gl.joinmc.link')} />
        </Field>
      </Group>
      <Group legend={t('Backups')}>
        <Field label={t('Backups behalten')} hint={`${t('0 = unbegrenzt.')} ${t('Vorhanden: {n}, zusammen {mb} MB.', { n: w.backups, mb: (w.backupBytes / 1024 ** 2).toLocaleString(locale(), { maximumFractionDigits: 1 }) })}`}>
          <Input name="backupKeep" readOnly={!may(w, 'backups')} type="number" min={0} max={1000} step={1} required defaultValue={backupKeep(w)} />
        </Field>
      </Group>
      <Group legend="server.properties" className="col-span-full">
        <Field label={t('Weitere Einstellungen')} hint={<>{t('Eine pro Zeile als schlüssel=wert, z.B. view-distance=16. Die Liste aller Schlüssel steht im')} <a className="underline" href="https://minecraft.wiki/w/Server.properties" target="_blank" rel="noreferrer">Minecraft-Wiki</a>.</>}>
          <textarea name="properties" defaultValue={s.properties} rows={5} maxLength={4000} spellCheck={false} placeholder={'view-distance=16\nspawn-protection=0'}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-[13px] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        </Field>
      </Group>
      <div className={`col-span-full flex flex-wrap items-center gap-3 ${dirty ? 'sticky bottom-3 z-10 rounded-xl border bg-popover p-3 shadow-lg' : ''}`}>
        {dirty && <p role="status" className="min-w-0 flex-1 basis-48 text-sm">
          <span className="font-medium">{t('Ungespeicherte Änderungen')}</span>
          {restart && w.status !== 'stopped' && <span className="block text-[13px] text-muted-foreground">{t('Wirkt erst nach einem Neustart.')}</span>}
        </p>}
        {dirty && <Button type="button" variant="outline" className="min-h-11" onClick={() => setRev(rev + 1)}>{t('Verwerfen')}</Button>}
        <Button type="submit" className="min-h-11" disabled={busy || !dirty}>{t('Änderungen speichern')}</Button>
      </div>
    </form>

    {!w.modpack && <Software w={w} />}

    {admin && <Access w={w} />}

    {admin && <Group legend={t('Server löschen')} className="border-destructive/30">
      <p className="text-[13px] text-muted-foreground">{t('Löscht den Server und seinen playit-Tunnel. Die Backups im Ordner backups/ bleiben erhalten, außer du wählst beim Löschen etwas anderes.')}</p>
      <div><ActButton variant="destructive" run={async () => {
        const list = await api<{ size: number }[]>(`/api/servers/${w.id}/backups`).catch(() => [])
        const mb = (list.reduce((sum, b) => sum + b.size, 0) / 1024 ** 2).toLocaleString(locale(), { maximumFractionDigits: 1 })
        let backups = false
        if (!await confirm({
          title: t('„{name}“ löschen?', w), text: t('Der Server wird gestoppt und gelöscht. Wiederherstellen geht nur noch aus einem Backup im Ordner backups/.'), ok: t('Server löschen'), danger: true,
          toggle: list.length ? { label: list.length === 1 ? t('Auch das Backup löschen ({mb} MB)', { mb }) : t('Auch alle Backups löschen ({n} Backups, {mb} MB)', { n: list.length, mb }), warning: t('Server, Welt und alle Backups werden endgültig gelöscht. Nichts davon ist wiederherstellbar.'), onChange: on => { backups = on } } : undefined,
        })) return
        unsaved.dirty = false // the form goes away with the server
        if (await act(() => api(`/api/servers/${w.id}${backups ? '?backups=1' : ''}`, { method: 'DELETE' }), t('Server gelöscht'))) location.hash = '#/'
      }}>{t('Server löschen …')}</ActButton></div>
    </Group>}
  </div>
}

/** Switching the server software: the server makes a backup, parks what doesn't fit and brings back what was parked. */
function Software({ w }: { w: Server }) {
  const current = loaderOf(w)
  const [to, setTo] = useState<Loader>(current)
  const [versions, setVersions] = useState<Versions | null>(null)
  const [version, setVersion] = useState(w.version)
  useEffect(() => { setVersions(null); loadVersions(to).then(v => { setVersions(v); setVersion(v.versions.includes(w.version) ? w.version : v.versions[0] ?? '') }) }, [to, w.version])
  const stopped = w.status === 'stopped'
  const same = to === current
  // Mod blocks survive only on the same mod loader (Magma runs Forge mods).
  const mods = (l: Loader) => ({ fabric: 'fabric', forge: 'forge', magma: 'forge', neoforge: 'neoforge' } as Partial<Record<Loader, string>>)[l]
  const lost = !!mods(current) && w.mods.length > 0 && mods(current) !== mods(to)

  async function run() {
    const text = [
      t('Von {from} {old} auf {to} {version}.', { from: LOADERS[current].name, old: w.version, to: LOADERS[to].name, version }),
      same ? t('Vorher wird automatisch ein Backup angelegt. Alle Mods und Plugins bleiben eingetragen, was nicht zur neuen Version passt, wird dir angezeigt.')
        : t('Vorher wird automatisch ein Backup angelegt. Mods, Plugins und hochgeladene .jar-Dateien, die nicht passen, werden geparkt und kommen zurück, wenn du wieder wechselst.'),
      lost ? t('Blöcke und Items aus Mods verschwinden aus der Welt.') : '',
      cmpVersion(version, w.version) > 0 ? t('Achtung: {version} ist älter als {old}. Eine Welt auf eine ältere Version zu bringen kann sie beschädigen.', { version, old: w.version }) : '',
      same ? '' : loaderHint(to, versions),
    ].filter(Boolean).join('\n\n')
    if (!await confirm({ title: same ? t('Auf Minecraft {version} wechseln?', { version }) : t('Auf {name} wechseln?', LOADERS[to]), text, ok: t('Backup und wechseln'), danger: lost || cmpVersion(version, w.version) > 0 })) return
    await act(async () => {
      const r = await api<{ parked: string[]; restored: string[]; incompatible?: Incompatible[] }>(`/api/servers/${w.id}/loader`, { body: { loader: to, version } })
      const notes = [r.parked.length ? t('Geparkt: {list}.', { list: r.parked.join(', ') }) : '', r.restored.length ? t('Zurück: {list}.', { list: r.restored.join(', ') }) : ''].filter(Boolean).join(' ')
      toast.success(`${t('Backup läuft, danach läuft der Server mit {name}.', { name: same ? `Minecraft ${version}` : LOADERS[to].name })} ${notes}`, { duration: 10000 })
      showIncompatible(w, r.incompatible ?? [], version)
    })
  }

  return <Group legend={t('Server-Software und Version')}>
    <div className="grid gap-3 @sm:grid-cols-2">
      <Field label={t('Software')}><Select value={to} onChange={e => setTo(e.target.value as Loader)}>{loaderOptions()}</Select></Field>
      <Field label={t('Minecraft-Version')}>
        <Select value={version} onChange={e => setVersion(e.target.value)} disabled={!versions}>{versions?.versions.map(v => <NativeSelectOption key={v}>{v}</NativeSelectOption>)}</Select>
      </Field>
    </div>
    {to !== current && loaderHint(to, versions) && <p className="text-[13px] text-muted-foreground">{loaderHint(to, versions)}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <ActButton variant="outline" disabled={!stopped || !version || (same && version === w.version)} run={run}>{t('Wechseln …')}</ActButton>
      {!stopped && <span className="text-[13px] text-muted-foreground">{t('Stopp den Server zuerst.')}</span>}
    </div>
  </Group>
}
