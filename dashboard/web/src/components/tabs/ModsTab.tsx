import { useState } from 'react'
import { ChevronRight, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, confirm } from '@/components/bits'
import { Select } from '@/components/CreateServerDialog'
import { Empty, List, Row } from '@/components/tabs/PlayersTab'
import { LOADERS, abc, act, api, loaderOf, packDone, plugins, whyNot, type Incompatible, type Mod, type Server } from '@/lib/api'

/** Step 2 of adding a modpack: say what doesn't fit the server's version, then add the rest if wanted. */
async function addPack(w: Server, check: Promise<{ token: string; name: string; incompatible: Incompatible[] }>) {
  const r = await check
  const n = r.incompatible.length
  if (n && !(await confirm({
    title: n === 1 ? `1 Teil von ${r.name} passt nicht` : `${n} Teile von ${r.name} passen nicht`,
    text: `Für Minecraft ${w.version} gibt es davon keine Version:\n\n${r.incompatible.map(i => `• ${whyNot(i)}`).join('\n')}\n\nDen Rest trotzdem hinzufügen? Was nicht passt, bleibt draußen.`,
    ok: 'Rest hinzufügen',
  }))) return
  packDone(await api(`/api/servers/${w.id}/packs/apply`, { body: { token: r.token } }))
}

type Hit = { slug: string; title: string; description: string; icon?: string; clientOnly: boolean; clientToo: boolean }
const TYPES = { mod: 'Mods', shader: 'Shader', resourcepack: 'Ressourcenpakete', datapack: 'Datenpakete', modpack: 'Modpacks' }
/** Search types for the server's software: plugins instead of mods on Paper & co., neither on Vanilla, modpacks only for mod loaders. */
const typesFor = (w: Server): Partial<typeof TYPES> => {
  const { kind } = LOADERS[loaderOf(w)]
  const { mod, modpack, ...rest } = TYPES
  return kind === 'none' ? rest : kind === 'plugins' ? { mod: 'Plugins', ...rest } : kind === 'hybrid' ? { mod, ...rest } : TYPES
}
const EXTRA: Record<string, string> = { shader: 'Shader', resourcepack: 'Ressourcenpaket', datapack: 'Datenpaket' }
const Tag = ({ children }: { children: React.ReactNode }) =>
  <span className="rounded-md border bg-secondary px-2 py-0.5 text-xs whitespace-nowrap text-muted-foreground">{children}</span>
const Hint = ({ children }: { children: React.ReactNode }) => <p className="mb-2.5 text-[13px] text-muted-foreground">{children}</p>

// Which sections are closed survives reloads.
const closed = new Set<string>(JSON.parse(localStorage.closedSections || '[]'))
function Section({ id, title, count, children }: { id: string; title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(!closed.has(id))
  const toggle = (o: boolean) => {
    setOpen(o)
    if (o) closed.delete(id); else closed.add(id)
    localStorage.closedSections = JSON.stringify([...closed])
  }
  return (
    <Collapsible open={open} onOpenChange={toggle} className="mt-7">
      <CollapsibleTrigger className="group mb-2.5 flex min-h-8 items-center gap-2 rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        <h3 className="font-semibold">{title}</h3>
        <span className="min-w-5.5 rounded-full bg-secondary px-1.5 text-center text-xs text-muted-foreground">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

/** Button-styled label around a hidden file input. */
const UploadButton = ({ accept, multiple, onFiles, children }: { accept: string; multiple?: boolean; onFiles: (f: File[]) => void; children: React.ReactNode }) => (
  <Button variant="outline" size="sm" asChild className="mt-2">
    <label><Upload />{children}<input type="file" hidden accept={accept} multiple={multiple} onChange={e => { onFiles([...e.target.files!]); e.target.value = '' }} /></label>
  </Button>
)

export function ModsTab({ w }: { w: Server }) {
  const del = (path: string) => () => act(() => api(path, { method: 'DELETE' }), 'Entfernt')
  const modRow = (m: Mod, tag?: string) => (
    <Row key={m.slug}>
      <a className="flex-1 hover:text-primary" href={`https://modrinth.com/mod/${m.slug}`} target="_blank" rel="noopener">{m.title}</a>
      {tag && <Tag>{tag}</Tag>}
      <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/mods/${m.slug}`)}>Entfernen</ActButton>
    </Row>
  )
  const byTitle = (m: Mod) => m.title ?? m.slug
  const friends = abc([...w.mods.filter(m => m.clientToo).map(m => [m, 'Pflicht'] as const), ...w.clientMods.map(m => [m, 'optional'] as const)], ([m]) => byTitle(m))
  const extras = abc(w.extras ?? [], byTitle)
  const packs = abc(w.packs ?? [], p => p.name)

  return <>
    <Hint>Änderungen an Mods wirken beim nächsten Start des Servers.</Hint>
    <h3 className="mt-5 mb-2.5 font-semibold">{plugins(loaderOf(w)) ? 'Plugins' : 'Mods'} suchen (Modrinth)</h3>
    <Search w={w} key={loaderOf(w)} />

    <Section id="server" title={plugins(loaderOf(w)) ? 'Plugins' : 'Server-Mods'} count={w.mods.length}>
      <List>{abc(w.mods, byTitle).map(m => modRow(m))}{!w.mods.length && <Empty>Keine</Empty>}</List>
    </Section>

    <Section id="friends" title="Mods für Freunde" count={friends.length}>
      <Hint>Diese Mods braucht jeder bei sich. „Pflicht“ heißt: ohne sie kommt man nicht auf den Server.</Hint>
      <List>{friends.map(([m, tag]) => modRow(m, tag))}{!friends.length && <Empty>Keine. Deine Freunde joinen mit normalem Minecraft.</Empty>}</List>
    </Section>

    <Section id="extras" title="Shader, Ressourcen- und Datenpakete" count={extras.length}>
      <Hint>Shader und Ressourcenpakete sind fürs Modpack deiner Freunde (Shader bringen Iris mit). Datenpakete laufen auf dem Server.</Hint>
      <List>{extras.map(e => modRow(e, EXTRA[e.type!]))}{!extras.length && <Empty>Keine</Empty>}</List>
    </Section>

    <Section id="jars" title="Eigene .jar-Dateien" count={w.jars.length}>
      {LOADERS[loaderOf(w)].kind !== 'mods' && <Hint>{LOADERS[loaderOf(w)].kind === 'none' ? 'Vanilla lädt keine .jar-Dateien.' : `Hochgeladene .jar-Dateien laufen auf ${LOADERS[loaderOf(w)].name} als Plugins.`}</Hint>}
      <List>
        {abc(w.jars, j => j).map(j => <Row key={j}><span className="flex-1 break-all">{j}</span>
          <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/jars/${encodeURIComponent(j)}`)}>Entfernen</ActButton></Row>)}
        {!w.jars.length && <Empty>Keine</Empty>}
      </List>
      <UploadButton accept=".jar" multiple onFiles={async fs => {
        for (const f of fs) await act(() => api(`/api/servers/${w.id}/jars?name=${encodeURIComponent(f.name)}`, { raw: f }), `${f.name} hochgeladen`)
      }}>.jar hochladen</UploadButton>
    </Section>

    <Section id="modpack" title="Modpacks" count={packs.length + (w.modpack ? 1 : 0)}>
      <Hint>Modpacks von Modrinth (oben suchen) und hochgeladene .mrpack-Dateien werden ausgepackt: Mods, Shader und Ressourcenpakete landen in den Listen oben. Entfernen nimmt wieder raus, was das Modpack hinzugefügt hat, außer ein anderes Modpack braucht es auch.</Hint>
      <List>
        {packs.map(p => <Row key={p.date}>
          <span className="flex-1 py-2">{p.name}<span className="block text-[13px] text-muted-foreground">
            Minecraft {p.mc} · {p.count} hinzugefügt · {p.slug ? 'von Modrinth' : 'hochgeladen'} am {new Date(p.date).toLocaleDateString('de-DE')}</span></span>
          <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/packs/${p.date}`)}>Entfernen</ActButton>
        </Row>)}
        {w.modpack && <Row>
          <span className="flex-1 py-2">{w.modpack === '/data/modpack.mrpack' ? 'Hochgeladene .mrpack-Datei' : w.modpack}
            <span className="block text-[13px] text-muted-foreground">Ganzes Modpack, legt die Minecraft-Version fest</span></span>
          <ActButton size="sm" variant="outline" run={() => act(() => api(`/api/servers/${w.id}`, { method: 'PATCH', body: { modpack: null } }), 'Entfernt')}>Entfernen</ActButton>
        </Row>}
        {!packs.length && !w.modpack && <Empty>Noch keine</Empty>}
      </List>
      <UploadButton accept=".mrpack" onFiles={([f]) => f && act(() => {
        toast(`${f.name} wird ausgepackt …`)
        return addPack(w, api(`/api/servers/${w.id}/mrpack`, { raw: f }))
      })}>.mrpack hochladen</UploadButton>
    </Section>
  </>
}

function Search({ w }: { w: Server }) {
  const [q, setQ] = useState('')
  const types = typesFor(w)
  const [type, setType] = useState(Object.keys(types)[0] as keyof typeof TYPES)
  const [res, setRes] = useState<{ type: string; hits: Hit[]; next: number | null; error?: string } | null>(null)
  const [loading, setLoading] = useState(false)

  async function load(more: boolean) {
    setLoading(true)
    const base = more && res ? res : { type, hits: [], next: 0 }
    try {
      const params = new URLSearchParams({ q, type: base.type, loader: loaderOf(w), version: w.modpack ? '' : w.version, offset: String(base.next ?? 0) })
      const page = await api<{ hits: Hit[]; next: number | null }>(`/api/modrinth/search?${params}`)
      setRes({ type: base.type, hits: [...base.hits, ...page.hits], next: page.next })
    } catch (e) {
      if (more) toast.error((e as Error).message); else setRes({ type, hits: [], next: null, error: (e as Error).message })
    } finally { setLoading(false) }
  }

  const added = (m: Hit) => res?.type === 'modpack'
    ? (w.packs ?? []).some(p => p.slug === m.slug)
    : [...w.mods, ...w.clientMods, ...(w.extras ?? [])].some(x => x.slug === m.slug)
  const add = (m: Hit) => res!.type === 'modpack'
    ? act(() => { toast(`${m.title} wird geladen und ausgepackt …`); return addPack(w, api(`/api/servers/${w.id}/modpacks`, { body: { slug: m.slug } })) })
    : act(() => api(`/api/servers/${w.id}/mods`, { body: { ...m, type: res!.type } }),
      res!.type === 'mod' && m.clientOnly ? `${m.title} steht jetzt in der Liste für Freunde` : `${m.title} hinzugefügt`)

  return <>
    <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); load(false) }}>
      <Input value={q} onChange={e => setQ(e.target.value)} placeholder="z.B. lithium, chunky, terralith" aria-label="Suche" className="h-9 min-w-48 flex-1" />
      <Select value={type} onChange={e => setType(e.target.value as keyof typeof TYPES)} aria-label="Typ" className="w-auto">
        {Object.entries(types).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}
      </Select>
      <Button type="submit" disabled={loading} className="h-9">Suchen</Button>
    </form>
    {(res || loading) && <List className="mt-2.5">
      {res?.error ? <li className="flex min-h-12 items-center px-4 text-destructive">{res.error}</li>
        : !res ? <Empty>Suche …</Empty>
        : !res.hits.length ? <Empty>Nichts gefunden für {res.type === 'mod' || res.type === 'modpack' ? LOADERS[loaderOf(w)].name : 'Minecraft'} {w.version}.</Empty>
        : res.hits.map((m, i) => (
          // Animated List: hits drop in one after another (per page).
          <motion.li key={m.slug} className="flex min-h-12 items-center gap-3 px-4 py-2"
            initial={{ opacity: 0, y: 6, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay: 0.035 * (i % 15), duration: 0.3 }}>
              {m.icon ? <img src={m.icon} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg" /> : <span className="size-9 shrink-0 rounded-lg bg-secondary" />}
              <span className="min-w-0 flex-1"><strong className="font-medium">{m.title}</strong>
                <span className="block truncate text-[13px] text-muted-foreground">{m.description}</span></span>
              {res.type === 'mod' && (m.clientOnly ? <Tag>nur Client</Tag> : m.clientToo ? <Tag>auch bei Freunden nötig</Tag> : null)}
              {added(m) ? <Button size="sm" variant="outline" disabled>Hinzugefügt</Button>
                : <ActButton size="sm" variant="outline" run={() => add(m)}>Hinzufügen</ActButton>}
          </motion.li>
        ))}
      {res && res.next !== null && !res.error && <li className="flex justify-center py-2">
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => load(true)}>{loading ? 'Lädt …' : 'Mehr laden'}</Button></li>}
    </List>}
  </>
}
