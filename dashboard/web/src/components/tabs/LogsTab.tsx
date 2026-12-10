import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelectOption } from '@/components/ui/native-select'
import { Select } from '@/components/CreateServerDialog'
import { api, type Server } from '@/lib/api'
import { locale, t, tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type LogFile = { file: string; size: number; time: number }
type Entry = { text: string; level: string }
const SHOWN = 3000 // more lines make the browser slow; the search still runs over all of them

// "[12:00:00] [Server thread/WARN]: …" (Minecraft) or "[12:00:00 WARN]: …" (Paper).
// Stack trace lines (indented, "Caused by", "... 16 more") belong to the entry above.
const LEVEL = /^\[[\d:.]+(?: (INFO|WARN|ERROR|FATAL))?\](?: \[[^\]]*\/(INFO|WARN|ERROR|FATAL)\])?/
const MORE = /^(\s|Caused by|\.\.\. \d+ more)/
function parse(text: string, into: Entry[] = []) {
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line) continue
    if (MORE.test(line) && into.length) { into[into.length - 1].text += `\n${line}`; continue }
    const m = line.match(LEVEL)
    into.push({ text: line, level: m?.[1] ?? m?.[2] ?? 'INFO' })
  }
  return into
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function highlight(text: string, q: string) {
  if (!q) return text
  return text.split(new RegExp(`(${esc(q)})`, 'gi')).map((p, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-amber/40 text-inherit">{p}</mark> : p))
}

export function LogsTab({ w }: { w: Server }) {
  const [files, setFiles] = useState<LogFile[] | null>(null)
  const [file, setFile] = useState('latest.log')
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [level, setLevel] = useState('')
  const box = useRef<HTMLPreElement>(null)

  useEffect(() => { api<LogFile[]>(`/api/servers/${w.id}/logs`).then(setFiles, e => setError(tr(e.message))) }, [w.id])

  // Loads the file; latest.log is then polled for what was added, like a slower console.
  useEffect(() => {
    let size = 0, done = false, timer: ReturnType<typeof setTimeout>
    setEntries(null)
    const load = async () => {
      try {
        const r = await api<{ text: string; from: number; size: number }>(`/api/servers/${w.id}/logs/${file}?from=${size}`)
        if (done) return
        if (r.from !== size || !r.text) setEntries(e => (r.from === size && e ? e : parse(r.text)))
        else setEntries(e => parse(r.text, [...(e ?? [])]))
        size = r.size
        setError('')
      } catch (e) { setError(tr((e as Error).message)) }
      if (file === 'latest.log' && !done) timer = setTimeout(load, 5000)
    }
    load()
    return () => { done = true; clearTimeout(timer) }
  }, [w.id, file])

  const hits = useMemo(() => (entries ?? []).filter(e =>
    (!level || (level === 'ERROR' ? e.level === 'ERROR' || e.level === 'FATAL' : e.level === level))
    && (!q || e.text.toLowerCase().includes(q.toLowerCase()))), [entries, q, level])

  // Stays at the bottom like the console, unless you scrolled up to read.
  const stick = useRef(true)
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [hits])

  const name = (f: LogFile) => f.file === 'latest.log' ? t('Aktuelles Log') : `${f.file.slice(0, 10)} (${f.file.split('-')[3].split('.')[0]}) · ${new Date(f.time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}`

  return <>
    <form className="mb-3 flex flex-wrap gap-2" onSubmit={e => e.preventDefault()}>
      <Select value={file} onChange={e => setFile(e.target.value)} aria-label={t('Logdatei')} className="w-auto min-w-48 [&>select]:h-9">
        {!files?.some(f => f.file === 'latest.log') && <NativeSelectOption value="latest.log">{t('Aktuelles Log')}</NativeSelectOption>}
        {files?.map(f => <NativeSelectOption key={f.file} value={f.file}>{name(f)}</NativeSelectOption>)}
      </Select>
      <div className="relative min-w-48 flex-1">
        <Input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQ('') }}
          placeholder={t('Im Log suchen')} aria-label={t('Im Log suchen')} className="h-9 pr-9" />
        {q && <button type="button" onClick={() => setQ('')} aria-label={t('Suche leeren')}
          className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
      </div>
      <Select value={level} onChange={e => setLevel(e.target.value)} aria-label={t('Level')} className="w-auto [&>select]:h-9">
        <NativeSelectOption value="">{t('Alle Zeilen')}</NativeSelectOption>
        <NativeSelectOption value="INFO">INFO</NativeSelectOption>
        <NativeSelectOption value="WARN">{t('Warnungen')}</NativeSelectOption>
        <NativeSelectOption value="ERROR">{t('Fehler')}</NativeSelectOption>
      </Select>
      <Button variant="outline" asChild className="h-9">
        <a href={`/api/servers/${w.id}/logs/${file}?download=1`} download><Download />{t('Herunterladen')}</a>
      </Button>
    </form>
    {error && <p role="alert" className="mb-3 text-[13px] text-destructive">{error}</p>}
    <pre ref={box} tabIndex={0} aria-label={t('Log')} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 20 }}
      className="h-[520px] overflow-auto rounded-xl border bg-black/85 p-4 font-mono text-[13px]/5 break-words whitespace-pre-wrap text-[#d7dde6] focus-visible:outline-none dark:bg-black/40">
      {!entries ? t('Lade …')
        : !hits.length ? (entries.length ? t('Keine Treffer') : t('Das Log ist leer.'))
        : hits.slice(-SHOWN).map((e, i) => <span key={i} className={cn('block', e.level === 'WARN' ? 'text-amber' : e.level === 'ERROR' || e.level === 'FATAL' ? 'text-destructive' : '')}>{highlight(e.text, q)}</span>)}
    </pre>
    <p className="mt-2 text-[13px] text-muted-foreground" aria-live="polite">
      {entries && (hits.length > SHOWN
        ? t('{hits} Treffer, gezeigt werden die letzten {shown}.', { hits: hits.length, shown: SHOWN })
        : t('{hits} von {all} Einträgen', { hits: hits.length, all: entries.length }))}
      {file === 'latest.log' && ` ${t('Aktualisiert sich alle 5 Sekunden.')}`}
    </p>
  </>
}
