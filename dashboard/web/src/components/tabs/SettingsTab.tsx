import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, confirm } from '@/components/bits'
import { Field, Select, loaderHint, loaderOptions } from '@/components/CreateServerDialog'
import { DIFFICULTIES, LOADERS, MODES, act, api, cmpVersion, loadVersions, loaderOf, type Loader, type Versions, type Server } from '@/lib/api'

const Group = ({ legend, children, className = '' }: { legend: string; children: React.ReactNode; className?: string }) => (
  <fieldset className={`grid gap-4 rounded-xl border bg-card px-5 pt-4 pb-5 ${className}`}>
    <legend className="-ml-1.5 px-1.5 font-semibold">{legend}</legend>{children}
  </fieldset>
)
const Check = ({ name, checked, children }: { name: string; checked: boolean; children: React.ReactNode }) =>
  <Label className="font-normal"><Checkbox name={name} defaultChecked={checked} />{children}</Label>

export function SettingsTab({ w }: { w: Server }) {
  const [versions, setVersions] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadVersions(loaderOf(w)).then(v => setVersions(v.versions)) }, [w.loader])
  if (!versions) return <p className="text-[13px] text-muted-foreground">Lade …</p>
  const s = w.settings

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body: Record<string, unknown> = {
      name: f.get('name'), memory: `${f.get('memory')}G`, address: f.get('address'),
      settings: {
        mode: f.get('mode'), difficulty: f.get('difficulty'), maxPlayers: f.get('maxPlayers'), motd: f.get('motd'), seed: f.get('seed'),
        whitelist: f.has('whitelist'), pvp: f.has('pvp'), onlineMode: f.has('onlineMode'), properties: f.get('properties'),
      },
    }
    if (f.get('version')) body.version = f.get('version')
    setBusy(true)
    await act(() => api(`/api/servers/${w.id}`, { method: 'PATCH', body }), w.status === 'stopped' ? 'Gespeichert' : 'Gespeichert. Neu starten, damit es wirkt.')
    setBusy(false)
  }

  return <div className="grid max-w-2xl gap-8">
    {/* key: the form picks up changes made elsewhere (e.g. whitelist on the players tab) */}
    <form key={JSON.stringify(w.settings) + w.name + w.version + w.memory} onSubmit={save} className="grid gap-4">
      <p className="text-[13px] text-muted-foreground">Änderungen wirken beim nächsten Start des Servers.</p>
      <Group legend="Allgemein">
        <Field label="Name"><Input name="name" defaultValue={w.name} maxLength={40} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Minecraft-Version">
            <Select name="version" defaultValue={w.version} disabled={!!w.modpack}>{versions.map(v => <NativeSelectOption key={v}>{v}</NativeSelectOption>)}</Select>
          </Field>
          <Field label="RAM in GB"><Input name="memory" type="number" min={1} max={64} step={1} required defaultValue={parseInt(w.memory)} /></Field>
        </div>
      </Group>
      <Group legend="Spiel">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Spielmodus"><Select name="mode" defaultValue={s.mode}>{Object.entries(MODES).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</Select></Field>
          <Field label="Schwierigkeit"><Select name="difficulty" defaultValue={s.difficulty}>{Object.entries(DIFFICULTIES).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</Select></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Max. Spieler"><Input name="maxPlayers" type="number" min={1} max={100} defaultValue={s.maxPlayers} /></Field>
          <Field label="Beschreibung (MOTD)"><Input name="motd" defaultValue={s.motd} maxLength={60} /></Field>
        </div>
        <Field label="Seed" hint="Wirkt nur, solange der Server noch nie gestartet wurde."><Input name="seed" defaultValue={s.seed} maxLength={40} /></Field>
        <Check name="pvp" checked={s.pvp}>PvP</Check>
      </Group>
      <Group legend="Zugang">
        <Check name="whitelist" checked={s.whitelist}>Whitelist (nur eingetragene Spieler)</Check>
        <Check name="onlineMode" checked={s.onlineMode}>Nur gekaufte Accounts (online-mode)</Check>
        <Field label="Adresse für Freunde" hint={<>Wird mit playit.gg automatisch gefüllt. Hat das nicht geklappt, leg auf playit.gg einen Minecraft-Java-Tunnel zu <code className="font-mono">10.77.1.{w.port - 25555}</code> Port 25565 an und trag die Adresse hier ein. LAN-Port: {w.port}.</>}>
          <Input name="address" defaultValue={w.address} placeholder="z.B. abc-xyz.gl.joinmc.link" />
        </Field>
      </Group>
      <Group legend="server.properties">
        <Field label="Weitere Einstellungen" hint={<>Eine pro Zeile als <code className="font-mono">schlüssel=wert</code>, z.B. <code className="font-mono">view-distance=16</code>. Die Liste aller Schlüssel steht im <a className="underline" href="https://minecraft.wiki/w/Server.properties" target="_blank" rel="noreferrer">Minecraft-Wiki</a>.</>}>
          <textarea name="properties" defaultValue={s.properties} rows={5} maxLength={4000} spellCheck={false} placeholder={'view-distance=16\nspawn-protection=0'}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-[13px] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        </Field>
      </Group>
      <div><Button type="submit" disabled={busy}>Änderungen speichern</Button></div>
    </form>

    {!w.modpack && <Software w={w} />}

    <Group legend="Server löschen" className="border-destructive/30">
      <p className="text-[13px] text-muted-foreground">Löscht den Server und seinen playit-Tunnel. Die Backups im Ordner <code className="font-mono">backups/</code> bleiben erhalten.</p>
      <div><ActButton variant="destructive" run={async () => {
        if (!await confirm({ title: `„${w.name}“ löschen?`, text: 'Die Server wird gestoppt und gelöscht. Wiederherstellen geht nur noch aus einem Backup im Ordner backups/.', ok: 'Server löschen', danger: true })) return
        if (await act(() => api(`/api/servers/${w.id}`, { method: 'DELETE' }), 'Server gelöscht')) location.hash = '#/'
      }}>Server löschen …</ActButton></div>
    </Group>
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
  // Mod blocks survive only on the same mod loader (Magma runs Forge mods).
  const mods = (l: Loader) => ({ fabric: 'fabric', forge: 'forge', magma: 'forge', neoforge: 'neoforge' } as Partial<Record<Loader, string>>)[l]
  const lost = !!mods(current) && w.mods.length > 0 && mods(current) !== mods(to)

  async function run() {
    const text = [
      `Von ${LOADERS[current].name} ${w.version} auf ${LOADERS[to].name} ${version}.`,
      'Vorher wird automatisch ein Backup angelegt. Mods, Plugins und hochgeladene .jar-Dateien, die nicht passen, werden geparkt und kommen zurück, wenn du wieder wechselst.',
      lost ? 'Blöcke und Items aus Mods verschwinden aus der Welt.' : '',
      cmpVersion(version, w.version) > 0 ? `Achtung: ${version} ist älter als ${w.version}. Eine Welt auf eine ältere Version zu bringen kann sie beschädigen.` : '',
      loaderHint(to, versions),
    ].filter(Boolean).join('\n\n')
    if (!await confirm({ title: `Auf ${LOADERS[to].name} wechseln?`, text, ok: 'Backup und wechseln', danger: lost || cmpVersion(version, w.version) > 0 })) return
    await act(async () => {
      const r = await api<{ parked: string[]; restored: string[] }>(`/api/servers/${w.id}/loader`, { body: { loader: to, version } })
      const notes = [r.parked.length ? `Geparkt: ${r.parked.join(', ')}.` : '', r.restored.length ? `Zurück: ${r.restored.join(', ')}.` : ''].filter(Boolean).join(' ')
      toast.success(`Backup läuft, danach läuft der Server mit ${LOADERS[to].name}. ${notes}`, { duration: 10000 })
    })
  }

  return <Group legend="Server-Software">
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Software"><Select value={to} onChange={e => setTo(e.target.value as Loader)}>{loaderOptions}</Select></Field>
      <Field label="Minecraft-Version">
        <Select value={version} onChange={e => setVersion(e.target.value)} disabled={!versions}>{versions?.versions.map(v => <NativeSelectOption key={v}>{v}</NativeSelectOption>)}</Select>
      </Field>
    </div>
    {to !== current && loaderHint(to, versions) && <p className="text-[13px] text-muted-foreground">{loaderHint(to, versions)}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <ActButton variant="outline" disabled={!stopped || to === current || !version} run={run}>Wechseln …</ActButton>
      {!stopped && <span className="text-[13px] text-muted-foreground">Stopp den Server zuerst.</span>}
    </div>
  </Group>
}
