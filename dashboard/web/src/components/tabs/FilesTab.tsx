import { useCallback, useEffect, useRef, useState } from 'react'
import { Archive, ArchiveRestore, ArrowLeft, Download, File, FilePlus, Folder, FolderPlus, Pencil, Trash2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ActButton, confirm } from '@/components/bits'
import { Empty, List } from '@/components/tabs/PlayersTab'
import { act, api, may, filesDir, filesFilter, filesLink, type Server } from '@/lib/api'
import { squash } from '@/lib/config'
import { locale, t, tr } from '@/lib/i18n'

type Entry = { name: string; dir: boolean; size: number; time: number }
const TEXT = /\.(json|json5|toml|properties|ya?ml|cfg|conf|txt|log|mcmeta)$/i
const MAX_EDIT = 2 * 1024 * 1024, MAX_UPLOAD = 500 * 1024 * 1024
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)
const size = (n: number) => n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB`
  : `${(n / 1024 ** 2).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`
// Unsaved editor text, kept while you look at another tab or folder.
const drafts = new Map<string, string>()
addEventListener('beforeunload', e => { if (drafts.size) e.preventDefault() })

type Ask = { title: string; value: string; ok: string; run: (name: string) => Promise<unknown> }

export function FilesTab({ w }: { w: Server }) {
  const base = `/api/servers/${w.id}/files`
  const writable = may(w, 'files')
  const [dir, setDir] = useState(() => filesDir() ?? '')
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [dragging, setDragging] = useState(false)
  const [filter, setFilter] = useState(filesFilter)
  const current = useRef(dir)
  current.current = dir

  const load = useCallback(async () => {
    try {
      const r = await api<Entry[]>(`${base}?path=${encodeURIComponent(dir)}`)
      if (current.current !== dir) return // already in another folder
      setEntries(r)
      setPicked(p => p.filter(n => r.some(e => e.name === n)))
      setError('')
    } catch (e) { if (current.current === dir) { setEntries([]); setError(tr((e as Error).message)) } }
  }, [base, dir])
  useEffect(() => { load() }, [load])

  const go = (d: string) => {
    setDir(d); setEntries(null); setPicked([]); setEditing(null); setFilter('')
    history.replaceState(null, '', filesLink(w, d)) // no hashchange, so the page doesn't jump to the top
  }
  // A link from elsewhere (…/files/config) while this tab is already open.
  useEffect(() => {
    history.replaceState(null, '', filesLink(w, current.current, filesFilter()))
    const on = () => { const d = filesDir(); if (d !== null) { setDir(d); setEntries(null); setPicked([]); setEditing(null); setFilter(filesFilter()) } }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [w.id])

  /** Runs a change, then reads the folder again. */
  const change = async (fn: () => Promise<unknown>, done?: string) => { const ok = await act(fn, done); await load(); return ok }

  async function upload(list: File[]) {
    const into = dir
    const tooBig = list.filter(f => f.size > MAX_UPLOAD)
    if (tooBig.length) toast.error(t('Zu groß (höchstens 500 MB): {list}', { list: tooBig.map(f => f.name).join(', ') }))
    const ok = list.filter(f => f.size <= MAX_UPLOAD)
    const taken = ok.filter(f => entries?.some(e => e.name === f.name))
    if (taken.length && !(await confirm({ title: t('Vorhandene Dateien ersetzen?'), text: taken.map(f => f.name).join('\n'), ok: t('Ersetzen'), danger: true }))) return
    for (const f of ok) await change(() => api(`${base}/upload?path=${encodeURIComponent(join(into, f.name))}`, { raw: f }), t('{name} hochgeladen', f))
  }
  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (!writable) return
    if ([...e.dataTransfer.items].some(i => i.webkitGetAsEntry?.()?.isDirectory)) return void toast.error(t('Ordner kann man nicht hineinziehen. Pack ihn als ZIP und entpack ihn hier.'))
    upload([...e.dataTransfer.files])
  }

  const download = (names: string[]) => {
    const q = names.map(n => `path=${encodeURIComponent(join(dir, n))}`).join('&')
    Object.assign(document.createElement('a'), { href: `${base}/download?${q || `path=${encodeURIComponent(dir)}`}`, download: '' }).click()
  }
  async function remove() {
    if (!(await confirm({ title: t('Wirklich löschen?'), text: picked.join('\n'), ok: t('Löschen'), danger: true }))) return
    await change(() => api(`${base}/delete`, { body: { paths: picked.map(n => join(dir, n)) } }), t('Gelöscht'))
  }
  async function unzip(name: string) {
    if (!(await confirm({ title: t('{name} entpacken?', { name }), text: t('Die Dateien landen in diesem Ordner. Vorhandene Dateien mit gleichem Namen werden ersetzt.'), ok: t('Entpacken') }))) return
    await change(() => api(`${base}/unzip`, { body: { path: join(dir, name) } }), t('Entpackt'))
  }

  const create = (folder: boolean) => setAsk({
    title: folder ? t('Neuer Ordner') : t('Neue Datei'), value: '', ok: t('Anlegen'),
    run: async name => {
      const ok = await change(() => api(`${base}/new`, { body: { path: dir, name, dir: folder } }))
      if (ok && !folder && TEXT.test(name)) setEditing(name)
      return ok
    },
  })
  const rename = (name: string) => setAsk({
    title: t('Umbenennen'), value: name, ok: t('Umbenennen'),
    run: to => change(() => api(`${base}/rename`, { body: { path: join(dir, name), name: to } }), t('Umbenannt')),
  })
  const pack = () => setAsk({
    title: t('Als ZIP packen'), value: `${picked.length === 1 ? picked[0] : 'archive'}.zip`, ok: t('Packen'),
    run: name => change(() => api(`${base}/zip`, { body: { path: dir, name, paths: picked.map(n => join(dir, n)) } }), t('ZIP erstellt')),
  })

  const open = (e: Entry) => {
    if (e.dir) return go(join(dir, e.name))
    if (TEXT.test(e.name) && e.size <= MAX_EDIT) return setEditing(e.name)
    download([e.name])
  }
  const parts = dir ? dir.split('/') : []
  const shown = entries?.filter(e => !filter || squash(e.name).startsWith(filter))
  const all = !!shown?.length && picked.length === shown.length

  return <>
    {w.status !== 'stopped' && <p className="mb-3 rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-[13px] text-amber">
      {t('Der Server läuft. Dateien, die er gerade nutzt, kann er wieder überschreiben, und Änderungen wirken erst nach einem Neustart.')}
    </p>}

    <nav aria-label={t('Pfad')} className="mb-3 flex flex-wrap items-center gap-x-1 text-sm">
      {[t('Serverordner'), ...parts].map((p, i) => <span key={i} className="flex min-w-0 items-center gap-1">
        {i > 0 && <span className="text-muted-foreground">/</span>}
        <button type="button" onClick={() => go(parts.slice(0, i).join('/'))} aria-current={i === parts.length ? 'page' : undefined}
          className="min-h-9 rounded-md px-1.5 break-all hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-[current]:font-semibold">{p}</button>
      </span>)}
    </nav>

    {editing !== null ? <Editor key={join(dir, editing)} w={w} path={join(dir, editing)} onClose={() => { setEditing(null); load() }} /> : <>
      <div className="mb-3 flex flex-wrap gap-2">
        {writable && <>
        <Button variant="outline" size="sm" asChild>
          <label className="cursor-pointer focus-within:ring-3 focus-within:ring-ring/50"><Upload />{t('Hochladen')}
            <input type="file" multiple className="sr-only" onChange={e => { upload([...e.target.files!]); e.target.value = '' }} /></label>
        </Button>
        <Button variant="outline" size="sm" onClick={() => create(true)}><FolderPlus />{t('Neuer Ordner')}</Button>
        <Button variant="outline" size="sm" onClick={() => create(false)}><FilePlus />{t('Neue Datei')}</Button>
        </>}
        <Button variant="outline" size="sm" onClick={() => download(picked)}><Download />{picked.length ? t('Herunterladen') : t('Ordner herunterladen')}</Button>
        {writable && picked.length > 0 && <>
          {picked.length === 1 && <Button variant="outline" size="sm" onClick={() => rename(picked[0])}><Pencil />{t('Umbenennen')}</Button>}
          {picked.length === 1 && /\.zip$/i.test(picked[0]) && <ActButton variant="outline" size="sm" run={() => unzip(picked[0])}><ArchiveRestore />{t('Entpacken')}</ActButton>}
          <Button variant="outline" size="sm" onClick={pack}><Archive />{t('Als ZIP packen')}</Button>
          <ActButton variant="destructive" size="sm" run={remove}><Trash2 />{t('Löschen')}</ActButton>
        </>}
      </div>

      {filter && <p className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        {t('Nur Namen, die mit „{filter}“ anfangen.', { filter })}
        <Button variant="outline" size="sm" onClick={() => { setFilter(''); history.replaceState(null, '', filesLink(w, dir)) }}><X />{t('Alle zeigen')}</Button>
      </p>}
      {error && <p role="alert" className="mb-3 text-[13px] text-destructive">{error}</p>}
      <div onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false) }} onDrop={drop}
        className={dragging ? 'rounded-xl ring-2 ring-primary' : ''}>
        <List>
          {!!shown?.length && <li className="flex min-h-11 items-center gap-3 px-4 text-[13px] text-muted-foreground">
            <label className="flex min-h-11 items-center gap-3">
              <Checkbox checked={all} onCheckedChange={() => setPicked(all ? [] : shown.map(e => e.name))} />
              {picked.length ? t('{n} ausgewählt', { n: picked.length }) : t('Alle auswählen')}
            </label>
          </li>}
          {shown?.map(e => <li key={e.name} className="flex min-h-12 items-center gap-3 px-4">
            {/* The label makes the whole left edge tappable, not just the 16 px box. */}
            <label className="flex min-h-11 shrink-0 items-center">
              <Checkbox checked={picked.includes(e.name)} aria-label={t('{name} auswählen', e)}
                onCheckedChange={on => setPicked(p => (on ? [...p, e.name] : p.filter(n => n !== e.name)))} />
            </label>
            <button type="button" onClick={() => open(e)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md text-left hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
              {e.dir ? <Folder className="size-4 shrink-0 text-primary" /> : <File className="size-4 shrink-0 text-muted-foreground" />}
              <span className="break-all">{e.name}</span>
            </button>
            <span className="shrink-0 text-right text-[13px] text-muted-foreground tabular-nums">
              {!e.dir && <span className="block">{size(e.size)}</span>}
              <span className="block max-sm:text-xs">{new Date(e.time).toLocaleDateString(locale())}<span className="max-sm:hidden"> {new Date(e.time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</span></span>
            </span>
          </li>)}
          {!entries ? <Empty>{t('Lade …')}</Empty> : !shown?.length && <Empty>{t('Dieser Ordner ist leer.')}</Empty>}
        </List>
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">{t('Textdateien öffnen sich im Editor, alles andere wird heruntergeladen. Am PC kannst du Dateien auch hierher ziehen.')}</p>
    </>}

    <NameDialog ask={ask} onClose={() => setAsk(null)} />
  </>
}

function NameDialog({ ask, onClose }: { ask: Ask | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={!!ask} onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent>
        {ask && <form className="grid gap-4" onSubmit={async e => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name')).trim()
          if (!name || busy) return
          setBusy(true)
          try { if (await ask.run(name)) onClose() } finally { setBusy(false) }
        }}>
          <DialogHeader><DialogTitle>{ask.title}</DialogTitle></DialogHeader>
          <Input name="name" defaultValue={ask.value} autoFocus autoComplete="off" spellCheck={false} aria-label={t('Name')} />
          <DialogFooter><Button type="submit" disabled={busy}>{ask.ok}</Button></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  )
}

function Editor({ w, path, onClose }: { w: Server; path: string; onClose: () => void }) {
  const url = `/api/servers/${w.id}/files/content?path=${encodeURIComponent(path)}`
  const key = `${w.id}/${path}`
  const [saved, setSaved] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ text: string }>(url).then(r => { setSaved(r.text.replace(/\r\n/g, '\n')); setText(drafts.get(key) ?? r.text.replace(/\r\n/g, '\n')) }, e => setError(tr(e.message)))
  }, [url, key])
  const dirty = saved !== null && text !== saved

  const save = () => act(async () => {
    await api(url, { method: 'PUT', raw: new Blob([text]) })
    setSaved(text)
    drafts.delete(key)
  }, t('Gespeichert'))
  const close = async () => {
    if (dirty && !(await confirm({ title: t('Änderungen verwerfen?'), text: path, ok: t('Verwerfen'), danger: true }))) return
    drafts.delete(key)
    onClose()
  }

  return <>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={close}><ArrowLeft />{t('Zurück')}</Button>
      <span className="min-w-0 flex-1 font-mono text-[13px] break-all">{path}{dirty && <span className="text-amber"> · {t('nicht gespeichert')}</span>}</span>
      {may(w, 'files') && <ActButton size="sm" disabled={!dirty} run={save}>{t('Speichern')}</ActButton>}
    </div>
    {path === 'server.properties' && <p className="mb-3 text-[13px] text-muted-foreground">{t('Werte aus dem Tab „Einstellungen“ (z.B. Beschreibung und Schwierigkeit) überschreibt das Dashboard bei jedem Start.')}</p>}
    {error ? <p role="alert" className="text-destructive">{error}</p>
      : saved === null ? <p className="text-muted-foreground">{t('Lade …')}</p>
      : <textarea value={text} readOnly={!may(w, 'files')} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={path} wrap="off"
        onChange={e => { setText(e.target.value); if (e.target.value === saved) drafts.delete(key); else drafts.set(key, e.target.value) }}
        onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (dirty) save() } }}
        className="h-[520px] w-full resize-y rounded-xl border bg-black/85 p-4 font-mono text-[13px]/5 text-[#d7dde6] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-md:text-base dark:bg-black/40" />}
  </>
}
