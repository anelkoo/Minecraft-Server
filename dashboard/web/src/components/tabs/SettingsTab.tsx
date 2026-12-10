import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, confirm } from '@/components/bits'
import { Field, Select } from '@/components/CreateWorldDialog'
import { DIFFICULTIES, MODES, act, api, loadVersions, type World } from '@/lib/api'

const Group = ({ legend, children, className = '' }: { legend: string; children: React.ReactNode; className?: string }) => (
  <fieldset className={`grid gap-4 rounded-xl border bg-card px-5 pt-4 pb-5 ${className}`}>
    <legend className="-ml-1.5 px-1.5 font-semibold">{legend}</legend>{children}
  </fieldset>
)
const Check = ({ name, checked, children }: { name: string; checked: boolean; children: React.ReactNode }) =>
  <Label className="font-normal"><Checkbox name={name} defaultChecked={checked} />{children}</Label>

export function SettingsTab({ w }: { w: World }) {
  const [versions, setVersions] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadVersions().then(setVersions) }, [])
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
    await act(() => api(`/api/worlds/${w.id}`, { method: 'PATCH', body }), w.status === 'stopped' ? 'Gespeichert' : 'Gespeichert. Neu starten, damit es wirkt.')
    setBusy(false)
  }

  return <div className="grid max-w-2xl gap-8">
    {/* key: the form picks up changes made elsewhere (e.g. whitelist on the players tab) */}
    <form key={JSON.stringify(w.settings) + w.name + w.version + w.memory} onSubmit={save} className="grid gap-4">
      <p className="text-[13px] text-muted-foreground">Änderungen wirken beim nächsten Start der Welt.</p>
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
        <Field label="Seed" hint="Wirkt nur, solange die Welt noch nie gestartet wurde."><Input name="seed" defaultValue={s.seed} maxLength={40} /></Field>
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

    <Group legend="Welt löschen" className="border-destructive/30">
      <p className="text-[13px] text-muted-foreground">Löscht die Welt und ihren playit-Tunnel. Die Backups im Ordner <code className="font-mono">backups/</code> bleiben erhalten.</p>
      <div><ActButton variant="destructive" run={async () => {
        if (!await confirm({ title: `„${w.name}“ löschen?`, text: 'Die Welt wird gestoppt und gelöscht. Wiederherstellen geht nur noch aus einem Backup im Ordner backups/.', ok: 'Welt löschen', danger: true })) return
        if (await act(() => api(`/api/worlds/${w.id}`, { method: 'DELETE' }), 'Welt gelöscht')) location.hash = '#/'
      }}>Welt löschen …</ActButton></div>
    </Group>
  </div>
}
