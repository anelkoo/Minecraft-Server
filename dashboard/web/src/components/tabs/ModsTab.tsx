import { useEffect, useState } from 'react'
import { ChevronRight, Settings, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { NativeSelectOption } from '@/components/ui/native-select'
import { ActButton, SearchInput, confirm } from '@/components/bits'
import { Select } from '@/components/CreateServerDialog'
import { Empty, List, Row } from '@/components/tabs/PlayersTab'
import { LOADERS, abc, act, api, filesLink, loaderOf, packDone, plugins, whyNot, type Incompatible, type Mod, type Server } from '@/lib/api'
import { findConfig } from '@/lib/config'
import { locale, t, tr } from '@/lib/i18n'

/** Step 2 of adding a modpack: say what doesn't fit the server's version, then add the rest if wanted. */
async function addPack(w: Server, check: Promise<{ token: string; name: string; incompatible: Incompatible[] }>) {
  const r = await check
  const n = r.incompatible.length
  if (n && !(await confirm({
    title: n === 1 ? t('1 Teil von {name} passt nicht', r) : t('{n} Teile von {name} passen nicht', { n, name: r.name }),
    text: t('Für Minecraft {version} gibt es davon keine Version:\n\n{list}\n\nDen Rest trotzdem hinzufügen? Was nicht passt, bleibt draußen.', { version: w.version, list: r.incompatible.map(i => `• ${whyNot(i)}`).join('\n') }),
    ok: t('Rest hinzufügen'),
  }))) return
  packDone(await api(`/api/servers/${w.id}/packs/apply`, { body: { token: r.token } }))
}

type Hit = { slug: string; title: string; description: string; icon?: string; clientOnly: boolean; clientToo: boolean }
type Types = { mod: string; shader: string; resourcepack: string; datapack: string; modpack: string }
const TYPES = (): Types => ({ mod: t('Mods'), shader: t('Shader'), resourcepack: t('Ressourcenpakete'), datapack: t('Datenpakete'), modpack: t('Modpacks') })
/** Search types for the server's software: plugins instead of mods on Paper & co., neither on Vanilla, modpacks only for mod loaders. */
const typesFor = (w: Server): Partial<Types> => {
  const { kind } = LOADERS[loaderOf(w)]
  const all = TYPES(), { mod, modpack, ...rest } = all
  // Data packs first on Vanilla: they are the only thing that runs on the server there.
  return kind === 'none' ? { datapack: rest.datapack, shader: rest.shader, resourcepack: rest.resourcepack }
    : kind === 'plugins' ? { mod: t('Plugins'), ...rest } : kind === 'hybrid' ? { mod, ...rest } : all
}
const placeholder = (w: Server, type: keyof Types) => type === 'datapack' ? t('z.B. terralith')
  : type === 'shader' ? t('z.B. complementary')
  : type === 'resourcepack' ? t('z.B. faithful')
  : type === 'modpack' ? t('z.B. fabulously optimized')
  : plugins(loaderOf(w)) ? t('z.B. chunky, luckperms') : t('z.B. lithium, chunky, terralith')
/** Texts of the tab, in the words of what the server's software loads. */
const WORDS = () => ({
  mods: { hint: t('Änderungen an Mods wirken beim nächsten Start des Servers.'), search: t('Mods suchen (Modrinth)'), list: t('Server-Mods') },
  plugins: { hint: t('Änderungen an Plugins wirken beim nächsten Start des Servers.'), search: t('Plugins suchen (Modrinth)'), list: t('Plugins') },
  hybrid: { hint: t('Änderungen an Mods und Plugins wirken beim nächsten Start des Servers.'), search: t('Mods suchen (Modrinth)'), list: t('Server-Mods') },
  none: { hint: t('Änderungen an Datenpaketen wirken beim nächsten Start des Servers.'), search: t('Pakete suchen (Modrinth)'), list: '' },
})
const EXTRA = (): Record<string, string> => ({ shader: t('Shader'), resourcepack: t('Ressourcenpaket'), datapack: t('Datenpaket') })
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

/** What is in plugins/ or config/: undefined while loading, null if the server never made that folder. */
function useConfigFolder(w: Server) {
  const dir = plugins(loaderOf(w)) ? 'plugins' : 'config'
  const [entries, setEntries] = useState<{ name: string; dir: boolean }[] | null | undefined>()
  useEffect(() => {
    api<{ name: string; dir: boolean }[]>(`/api/servers/${w.id}/files?path=${dir}`).then(setEntries, () => setEntries(null))
  }, [w.id, w.status, dir])
  return entries
}

export function ModsTab({ w, openFiles }: { w: Server; openFiles: (link: string) => void }) {
  const folder = useConfigFolder(w)
  const configure = (m: Mod) => {
    const c = findConfig(folder!, m, plugins(loaderOf(w)))
    if (!c.found) toast.info(t('Keine passende Config für {title} gefunden.', m))
    openFiles(filesLink(w, c.dir, c.filter))
  }
  // The title sits on the wrapper: a disabled button gets no hover.
  const gear = (m: Mod) => <span title={folder === null ? t('Erst nach dem ersten Start vorhanden') : t('Konfiguration bearbeiten')}>
    <Button variant="ghost" size="icon" disabled={!folder} onClick={() => configure(m)} aria-label={t('Konfiguration von {title} bearbeiten', m)} className="relative before:absolute before:-inset-1.5"><Settings /></Button>
  </span>
  const del = (path: string) => () => act(() => api(path, { method: 'DELETE' }), t('Entfernt'))
  const modRow = (m: Mod, tag?: string, extra?: React.ReactNode) => (
    <Row key={m.slug}>
      <a className="flex-1 hover:text-primary" href={`https://modrinth.com/mod/${m.slug}`} target="_blank" rel="noopener">{m.title}</a>
      {tag && <Tag>{tag}</Tag>}
      {extra}
      <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/mods/${m.slug}`)}>{t('Entfernen')}</ActButton>
    </Row>
  )
  const byTitle = (m: Mod) => m.title ?? m.slug
  const friends = abc([...w.mods.filter(m => m.clientToo).map(m => [m, t('Pflicht')] as const), ...w.clientMods.map(m => [m, t('optional')] as const)], ([m]) => byTitle(m))
  const extras = abc(w.extras ?? [], byTitle)
  const packs = abc(w.packs ?? [], p => p.name)
  const own = abc(w.ownPacks ?? [], p => p.name)

  const { kind } = LOADERS[loaderOf(w)]
  const words = WORDS()[kind]
  const loadsMods = kind === 'mods' || kind === 'hybrid'

  // Sections that mean nothing for this software only show up while something is still listed in them.
  return <>
    <Hint>{words.hint}</Hint>
    <h3 className="mt-5 mb-2.5 font-semibold">{words.search}</h3>
    <Search w={w} key={loaderOf(w)} />

    {kind !== 'none' && <Section id="server" title={words.list} count={w.mods.length}>
      <List>{abc(w.mods, byTitle).map(m => modRow(m, undefined, gear(m)))}{!w.mods.length && <Empty>{t('Keine')}</Empty>}</List>
    </Section>}

    {(loadsMods || friends.length > 0) && <Section id="friends" title={t('Mods für Freunde')} count={friends.length}>
      <Hint>{t('Diese Mods braucht jeder bei sich. „Pflicht“ heißt: ohne sie kommt man nicht auf den Server.')}</Hint>
      <List>{friends.map(([m, tag]) => modRow(m, tag))}{!friends.length && <Empty>{t('Keine. Deine Freunde joinen mit normalem Minecraft.')}</Empty>}</List>
    </Section>}

    <Section id="extras" title={t('Shader, Ressourcen- und Datenpakete')} count={extras.length + own.length}>
      <Hint>{t('Shader und Ressourcenpakete sind fürs Modpack deiner Freunde (Shader bringen Iris mit). Datenpakete laufen auf dem Server.')}</Hint>
      <List>
        {extras.map(e => modRow(e, EXTRA()[e.type!]))}
        {own.map(p => <Row key={`${p.type}/${p.name}`}>
          <span className="min-w-0 flex-1 py-2 break-all">{p.name}<span className="block text-[13px] text-muted-foreground">{EXTRA()[p.type]} · {t('eigene Datei')}</span></span>
          <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/packfiles/${p.type}/${encodeURIComponent(p.name)}`)}>{t('Entfernen')}</ActButton>
        </Row>)}
        {!extras.length && !own.length && <Empty>{t('Keine')}</Empty>}
      </List>
      <OwnPackUpload w={w} />
    </Section>

    {(kind !== 'none' || w.jars.length > 0) && <Section id="jars" title={t('Eigene .jar-Dateien')} count={w.jars.length}>
      {kind !== 'mods' && <Hint>{kind === 'none' ? t('Vanilla lädt keine .jar-Dateien.') : t('Hochgeladene .jar-Dateien laufen auf {name} als Plugins.', LOADERS[loaderOf(w)])}</Hint>}
      <List>
        {abc(w.jars, j => j).map(j => <Row key={j}><span className="flex-1 break-all">{j}</span>
          <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/jars/${encodeURIComponent(j)}`)}>{t('Entfernen')}</ActButton></Row>)}
        {!w.jars.length && <Empty>{t('Keine')}</Empty>}
      </List>
      <UploadButton accept=".jar" multiple onFiles={async fs => {
        for (const f of fs) await act(() => api(`/api/servers/${w.id}/jars?name=${encodeURIComponent(f.name)}`, { raw: f }), t('{name} hochgeladen', f))
      }}>{t('.jar hochladen')}</UploadButton>
    </Section>}

    {(kind === 'mods' || packs.length > 0 || w.modpack) && <Section id="modpack" title={t('Modpacks')} count={packs.length + (w.modpack ? 1 : 0)}>
      <Hint>{t('Modpacks von Modrinth (oben suchen) und hochgeladene .mrpack-Dateien werden ausgepackt: Mods, Shader und Ressourcenpakete landen in den Listen oben. Entfernen nimmt wieder raus, was das Modpack hinzugefügt hat, außer ein anderes Modpack braucht es auch.')}</Hint>
      <List>
        {packs.map(p => <Row key={p.date}>
          <span className="flex-1 py-2">{p.name}<span className="block text-[13px] text-muted-foreground">
            {(p.slug ? t('Minecraft {mc} · {count} hinzugefügt · von Modrinth am {date}', { ...p, date: new Date(p.date).toLocaleDateString(locale()) }) : t('Minecraft {mc} · {count} hinzugefügt · hochgeladen am {date}', { ...p, date: new Date(p.date).toLocaleDateString(locale()) }))}</span></span>
          <ActButton size="sm" variant="outline" run={del(`/api/servers/${w.id}/packs/${p.date}`)}>{t('Entfernen')}</ActButton>
        </Row>)}
        {w.modpack && <Row>
          <span className="flex-1 py-2">{w.modpack === '/data/modpack.mrpack' ? t('Hochgeladene .mrpack-Datei') : w.modpack}
            <span className="block text-[13px] text-muted-foreground">{t('Ganzes Modpack, legt die Minecraft-Version fest')}</span></span>
          <ActButton size="sm" variant="outline" run={() => act(() => api(`/api/servers/${w.id}`, { method: 'PATCH', body: { modpack: null } }), t('Entfernt'))}>{t('Entfernen')}</ActButton>
        </Row>}
        {!packs.length && !w.modpack && <Empty>{t('Noch keine')}</Empty>}
      </List>
      <UploadButton accept=".mrpack" onFiles={([f]) => f && act(() => {
        toast(t('{name} wird ausgepackt …', f))
        return addPack(w, api(`/api/servers/${w.id}/mrpack`, { raw: f }))
      })}>{t('.mrpack hochladen')}</UploadButton>
    </Section>}
  </>
}

/** Own .zip packs. Their version can't be checked, so the text says so. */
function OwnPackUpload({ w }: { w: Server }) {
  const [type, setType] = useState('')
  return <>
    <div className="flex flex-wrap items-end gap-2">
      <Select value={type} onChange={e => setType(e.target.value)} aria-label={t('Art des eigenen Pakets')} className="mt-2 w-auto">
        <NativeSelectOption value="">{t('Art automatisch erkennen')}</NativeSelectOption>
        {Object.entries(EXTRA()).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}
      </Select>
      <UploadButton accept=".zip" multiple onFiles={async fs => {
        for (const f of fs) await act(() => api(`/api/servers/${w.id}/packfiles?type=${type}&name=${encodeURIComponent(f.name)}`, { raw: f }), t('{name} hochgeladen', f))
      }}>{t('Eigenes Paket hochladen (.zip)')}</UploadButton>
    </div>
    <p className="mt-2 text-[13px] text-muted-foreground">{t('Eigene Dateien werden nicht auf die Minecraft-Version geprüft.')}</p>
  </>
}

function Search({ w }: { w: Server }) {
  const [q, setQ] = useState('')
  const types = typesFor(w)
  const [type, setType] = useState(Object.keys(types)[0] as keyof Types)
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
      if (more) toast.error(tr((e as Error).message)); else setRes({ type, hits: [], next: null, error: tr((e as Error).message) })
    } finally { setLoading(false) }
  }

  const added = (m: Hit) => res?.type === 'modpack'
    ? (w.packs ?? []).some(p => p.slug === m.slug)
    : [...w.mods, ...w.clientMods, ...(w.extras ?? [])].some(x => x.slug === m.slug)
  const add = (m: Hit) => res!.type === 'modpack'
    ? act(() => { toast(t('{title} wird geladen und ausgepackt …', m)); return addPack(w, api(`/api/servers/${w.id}/modpacks`, { body: { slug: m.slug } })) })
    : act(() => api(`/api/servers/${w.id}/mods`, { body: { ...m, type: res!.type } }),
      res!.type === 'mod' && m.clientOnly ? t('{title} steht jetzt in der Liste für Freunde', m) : t('{title} hinzugefügt', m))

  return <>
    <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); load(false) }}>
      {/* Emptying the field also takes the old hits away. */}
      <SearchInput value={q} onValue={v => { setQ(v); if (!v) setRes(null) }} placeholder={placeholder(w, type)} aria-label={t('Suche')} className="min-w-48 flex-1" />
      <Select value={type} onChange={e => setType(e.target.value as keyof Types)} aria-label={t('Typ')} className="w-auto">
        {Object.entries(types).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}
      </Select>
      <Button type="submit" disabled={loading} className="h-9">{t('Suchen')}</Button>
    </form>
    {(res || loading) && <List className="mt-2.5">
      {res?.error ? <li className="flex min-h-12 items-center px-4 text-destructive">{res.error}</li>
        : !res ? <Empty>{t('Suche …')}</Empty>
        : !res.hits.length ? <Empty>{t('Nichts gefunden für {what} {version}.', { what: res.type === 'mod' || res.type === 'modpack' ? LOADERS[loaderOf(w)].name : 'Minecraft', version: w.version })}</Empty>
        : res.hits.map((m, i) => (
          // Animated List: hits drop in one after another (per page).
          <motion.li key={m.slug} className="flex min-h-12 items-center gap-3 px-4 py-2"
            initial={{ opacity: 0, y: 6, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay: 0.035 * (i % 15), duration: 0.3 }}>
              {m.icon ? <img src={m.icon} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg" /> : <span className="size-9 shrink-0 rounded-lg bg-secondary" />}
              <span className="min-w-0 flex-1"><strong className="font-medium">{m.title}</strong>
                <span className="block truncate text-[13px] text-muted-foreground">{m.description}</span></span>
              {res.type === 'mod' && (m.clientOnly ? <Tag>{t('nur Client')}</Tag> : m.clientToo ? <Tag>{t('auch bei Freunden nötig')}</Tag> : null)}
              {added(m) ? <Button size="sm" variant="outline" disabled>{t('Hinzugefügt')}</Button>
                : <ActButton size="sm" variant="outline" run={() => add(m)}>{t('Hinzufügen')}</ActButton>}
          </motion.li>
        ))}
      {res && res.next !== null && !res.error && <li className="flex justify-center py-2">
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => load(true)}>{loading ? t('Lädt …') : t('Mehr laden')}</Button></li>}
    </List>}
  </>
}
