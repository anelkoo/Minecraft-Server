import { useEffect, useState } from 'react'
import confetti from 'canvas-confetti'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { DIFFICULTIES, LOADERS, MODES, api, loadVersions, refresh, type Loader, type Versions, type Server } from '@/lib/api'

/** Label above a control, like every form in this dashboard. */
export const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) => (
  <Label className="flex flex-col items-stretch gap-1.5 text-[13px] font-normal text-muted-foreground">
    {label}{children}{hint && <span className="text-xs">{hint}</span>}
  </Label>
)
export const Select = ({ className, ...p }: React.ComponentProps<typeof NativeSelect>) => <NativeSelect {...p} className={cn('w-full [&>select]:h-9', className)} />

export const loaderOptions = Object.entries(LOADERS).map(([k, v]) =>
  <NativeSelectOption key={k} value={k}>{v.name}{v.experimental ? ' (experimentell)' : ''}</NativeSelectOption>)

/** What to know about a server software before picking it. */
export function loaderHint(l: Loader, v?: Versions | null) {
  const i = LOADERS[l]
  return [
    i.experimental,
    i.kind === 'plugins' ? 'Lädt Plugins statt Mods. Freunde joinen mit normalem Minecraft.' : i.kind === 'none' ? 'Ohne Mods und Plugins, nur Datenpakete.' : '',
    i.heavy ? 'Braucht mehr RAM, mindestens 4 GB.' : '',
    v && !v.checked ? 'Versionsliste ungeprüft: nicht jede Version gibt es für diese Software.' : '',
  ].filter(Boolean).join(' ')
}

// Confetti (Magic UI) as little grass and dirt blocks, once a server exists.
const celebrate = () => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 }, shapes: ['square'], colors: ['#5aa94b', '#8a5a33', '#22c55e', '#fbbf24'] })
}

export function CreateServerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [loader, setLoader] = useState<Loader>('fabric')
  const [versions, setVersions] = useState<Versions | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [orphans, setOrphans] = useState<{ id: string; count: number; time: number }[]>([])
  useEffect(() => { if (open) { setError(''); api<typeof orphans>('/api/orphan-backups').catch(() => []).then(setOrphans) } }, [open])
  useEffect(() => { if (open) { setVersions(null); loadVersions(loader).then(setVersions) } }, [open, loader])

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try {
      const { server: w, tunnelError } = await api<{ server: Server; tunnelError?: string }>('/api/servers', {
        body: {
          name: f.get('name'), restore: f.get('restore') || undefined, loader, version: f.get('version'), memory: `${f.get('memory')}G`,
          settings: { mode: f.get('mode'), difficulty: f.get('difficulty'), seed: f.get('seed'), whitelist: f.has('whitelist') },
        },
      })
      onOpenChange(false)
      if (tunnelError) toast.warning(`Server angelegt. playit-Tunnel fehlgeschlagen: ${tunnelError}`)
      else toast.success(f.get('restore') ? 'Server angelegt, das Backup wird eingespielt.' : 'Server angelegt. Jetzt starten!')
      celebrate()
      await refresh()
      location.hash = `#/server/${w.id}`
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Neuer Server</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Field label="Name"><Input name="name" required maxLength={40} placeholder="z.B. Survival mit Freunden" /></Field>
          {orphans.length > 0 && <Field label="Aus Backup eines gelöschten Servers" hint="Spielt das neueste Backup ein. Ältere findest du danach im Tab „Backups“. Software und Version wie bei der alten Server wählen.">
            <Select name="restore"><NativeSelectOption value="">Nein, neuer Server</NativeSelectOption>
              {orphans.map(o => <NativeSelectOption key={o.id} value={o.id}>Server {o.id}, Backup vom {new Date(o.time).toLocaleString('de-DE')} ({o.count})</NativeSelectOption>)}
            </Select>
          </Field>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Server-Software">
              <Select value={loader} onChange={e => setLoader(e.target.value as Loader)}>{loaderOptions}</Select>
            </Field>
            <Field label="Minecraft-Version">
              <Select name="version" key={loader} disabled={!versions}>{versions?.versions.map(v => <NativeSelectOption key={v}>{v}</NativeSelectOption>)}</Select>
            </Field>
          </div>
          {loaderHint(loader, versions) && <p className="-mt-2 text-[13px] text-muted-foreground">{loaderHint(loader, versions)}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Spielmodus"><Select name="mode">{['survival', 'creative', 'adventure'].map(k => <NativeSelectOption key={k} value={k}>{MODES[k]}</NativeSelectOption>)}</Select></Field>
            <Field label="Schwierigkeit"><Select name="difficulty" defaultValue="normal">{Object.entries(DIFFICULTIES).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</Select></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="RAM in GB"><Input name="memory" type="number" min={1} max={64} step={1} defaultValue={LOADERS[loader].heavy ? 4 : 3} key={loader} required /></Field>
            <Field label="Seed (optional)"><Input name="seed" maxLength={40} /></Field>
          </div>
          <Label className="font-normal"><Checkbox name="whitelist" /> Whitelist: nur eingetragene Spieler dürfen rein</Label>
          <p className="-mt-2 text-[13px] text-muted-foreground">Kannst du jederzeit im Tab „Spieler“ umschalten.</p>
          {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Abbrechen</Button>
            <Button type="submit" disabled={busy || !versions?.versions.length}>Server anlegen</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
