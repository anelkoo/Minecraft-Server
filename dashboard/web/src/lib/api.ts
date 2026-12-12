// Talks to the dashboard server: same endpoints as the old dashboard in /alt.
import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { locale, t, tr } from './i18n.ts'

export type Mod = { slug: string; title: string; clientToo?: boolean; type?: string }
export type Pack = { name: string; mc: string; count: number; date: number; slug?: string }
export type Server = {
  id: string; name: string; version: string; memory: string; port: number; lanIp: string; loader?: Loader
  progress?: { phase: 'image' | 'download' | 'mods' | 'world'; percent?: number }
  status: 'stopped' | 'starting' | 'running' | 'stopping' | 'backup'
  online?: number; rights: Partial<Record<Area, 'read' | 'write'>>; backups: number; backupBytes: number; backupKeep?: number; error?: string; address?: string; tunnelId?: string; modpack?: string
  settings: { mode: string; difficulty: string; maxPlayers: number; motd: string; seed: string; whitelist: boolean; pvp: boolean; onlineMode: boolean; properties?: string }
  mods: Mod[]; clientMods: Mod[]; extras?: Mod[]; jars: string[]; packs?: Pack[]; ownPacks?: { name: string; type: string }[]
}
export type Area = 'status' | 'power' | 'console' | 'logs' | 'players' | 'mods' | 'backups' | 'settings' | 'files'
/** What the signed-in user may do at this server; the dashboard server checks it again on every call. */
export const may = (w: Server, area: Area, level: 'read' | 'write' = 'write') => w.rights[area] === 'write' || w.rights[area] === level

export type Status = {
  eula: boolean; hostIp: string; servers: Server[]
  playit: { connected?: boolean; claim?: { status: string; url: string; error?: string } }
}

// Functions, so the texts follow the current language.
export const STATUS = (): Record<Server['status'], string> => ({ stopped: t('Gestoppt'), starting: t('Startet …'), running: t('Läuft'), stopping: t('Stoppt …'), backup: t('Backup läuft …') })
export const MODES = (): Record<string, string> => ({ survival: t('Überleben'), creative: t('Kreativ'), adventure: t('Abenteuer'), spectator: t('Zuschauer') })
export const DIFFICULTIES = (): Record<string, string> => ({ peaceful: t('Friedlich'), easy: t('Leicht'), normal: t('Normal'), hard: t('Schwer') })

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: Blob } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method || (opts.body !== undefined || opts.raw ? 'POST' : 'GET'), headers: {} }
  if (opts.raw) { init.body = opts.raw; init.headers = { 'content-type': 'application/octet-stream' } }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers = { 'content-type': 'application/json' } }
  const r = await fetch(path, init)
  const j = await r.json().catch(() => ({}))
  // The session ended (expired, signed out elsewhere): back to the login screen.
  if (r.status === 401 && path !== '/api/login') location.reload()
  if (!r.ok) throw new Error(j.error ? tr(j.error) : t('Fehler {status}', { status: r.status }))
  return j
}

// ---- status store: polled every 3 s, shared by every component ----
let data: Status | null = null
const subs = new Set<() => void>()
export async function refresh() {
  try { data = await api<Status>('/api/status') } catch { return }
  subs.forEach(f => f())
}
export const useStatus = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => data)
/** Only once someone is signed in. */
export function startStatus() {
  refresh()
  setInterval(refresh, 3000)
}

/** Runs an action, shows a toast for success or error, then refreshes the status. */
export async function act(fn: () => Promise<unknown>, done?: string) {
  try {
    await fn()
    if (done) toast.success(done)
    await refresh()
    return true
  } catch (e) {
    toast.error(tr((e as Error).message))
    return false
  }
}

// Server software, same keys as dashboard/src/loaders.ts. kind: what it loads; heavy = Forge-based, wants more RAM.
export type Loader = 'fabric' | 'forge' | 'neoforge' | 'vanilla' | 'paper' | 'purpur' | 'spigot' | 'bukkit' | 'magma'
type LoaderInfo = { name: string; kind: 'mods' | 'plugins' | 'none' | 'hybrid'; heavy?: boolean; experimental?: string }
export const LOADERS: Record<Loader, LoaderInfo> = {
  fabric: { name: 'Fabric', kind: 'mods' },
  forge: { name: 'Forge', kind: 'mods', heavy: true },
  neoforge: { name: 'NeoForge', kind: 'mods', heavy: true },
  vanilla: { name: 'Vanilla', kind: 'none' },
  paper: { name: 'Paper', kind: 'plugins' },
  purpur: { name: 'Purpur', kind: 'plugins' },
  spigot: { name: 'Spigot', kind: 'plugins', experimental: 'Der erste Start baut Spigot und dauert 5–10 Minuten.' },
  bukkit: { name: 'Bukkit', kind: 'plugins', experimental: 'Bukkit lässt sich nicht mehr automatisch herunterladen und startet meist nicht. Nimm Paper, das lädt alle Bukkit-Plugins.' },
  magma: { name: 'Magma (Ketting)', kind: 'hybrid', heavy: true, experimental: 'Magma wird nicht mehr entwickelt, gestartet wird der Nachfolger Ketting. Nur Minecraft 1.20.1.' },
}
export const loaderOf = (w: Server): Loader => w.loader ?? 'fabric'
/** Paper & co. load plugins, the rest mods. */
export const plugins = (l: Loader) => LOADERS[l].kind === 'plugins'

/** Versions the software has a build for; checked = false means its list was down and this is Mojang's. */
export type Versions = { versions: string[]; checked: boolean }
const versions = new Map<Loader, Promise<Versions>>()
export const loadVersions = (l: Loader = 'fabric') => {
  if (!versions.has(l)) versions.set(l, api<Versions>(`/api/versions?loader=${l}`).catch(() => { versions.delete(l); return { versions: [], checked: false } }))
  return versions.get(l)!
}
/** Newest first; negative when a is newer. */
export const cmpVersion = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
  return 0
}

/** Link that opens the Files tab in a folder (relative to the server's folder), optionally showing only names starting with `filter`. */
export const filesLink = (w: Server, dir = '', filter = '') => `#/server/${w.id}/files${dir ? `/${dir.split('/').map(encodeURIComponent).join('/')}` : ''}${filter ? `?q=${encodeURIComponent(filter)}` : ''}`
export const filesFilter = () => new URLSearchParams(location.hash.split('?')[1]).get('q') ?? ''
/** The folder named in such a link; null if the address isn't one. */
export function filesDir() {
  const m = location.hash.split('?')[0].match(/^#\/server\/\w+\/files(?:\/(.*))?$/)
  if (!m) return null
  try { return decodeURIComponent(m[1] ?? '').replace(/^\/+|\/+$/g, '') } catch { return '' }
}

export const lanAddr = (s: Status, w: Server) => `${s.hostIp || t('IP-deines-PCs')}:${w.port}`
export const versionText = (w: Server) => (w.modpack ? 'Modpack' : `${LOADERS[loaderOf(w)].name} ${w.version}`)
// navigator.clipboard only exists on HTTPS and localhost, so plain HTTP in the LAN needs the old way.
const legacyCopy = (text: string) => {
  const area = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text }))
  area.select()
  document.execCommand('copy')
  area.remove()
}
export const copy = (text: string) => Promise.resolve(navigator.clipboard ? navigator.clipboard.writeText(text) : legacyCopy(text)).then(() => toast.success(t('Kopiert')))
export const abc = <T,>(list: T[], key: (x: T) => string) => [...list].sort((a, b) => key(a).localeCompare(key(b), locale(), { sensitivity: 'base' }))

/** Something that has no file for the server's Minecraft version; `missing` = the dependency that hasn't. */
export type Incompatible = { slug: string; title: string; type?: string; missing?: string }
export const whyNot = (i: Incompatible) => (i.missing ? t('{title} (braucht {missing})', i) : i.title)

/** Checks the server's lists before a start or export. What doesn't fit gets a toast with a remove button. */
export async function checkFirst(w: Server) {
  const r = await api<{ incompatible: Incompatible[] }>(`/api/servers/${w.id}/check`).catch(() => null) // Modrinth down: don't block
  showIncompatible(w, r?.incompatible ?? [], w.version)
  return !r?.incompatible.length
}
export function showIncompatible(w: Server, list: Incompatible[], version: string) {
  for (const i of list) toast.warning(t('{what} passt nicht zu Minecraft {version}.', { what: whyNot(i), version }), {
    duration: 30000,
    action: { label: t('Entfernen'), onClick: () => act(() => api(`/api/servers/${w.id}/mods/${i.slug}`, { method: 'DELETE' }), t('{title} entfernt', i)) },
  })
}

/** Toast after a modpack was unpacked, with what didn't fit. */
export function packDone(r: { server: Server; mc: string; skipped: string[] }) {
  const w = r.server
  const notes = [
    r.mc && r.mc !== w.version && !w.modpack ? t('Das Modpack ist für Minecraft {mc}, der Server für {version}. Geladen wird jeweils die Version für {version}.', { mc: r.mc, version: w.version }) : '',
    r.skipped.length ? t('Nicht übernommen: {list}', { list: r.skipped.join(', ') }) : '',
  ].filter(Boolean)
  if (notes.length) toast.warning(`${t('Modpack ausgepackt.')} ${notes.join(' ')}`, { duration: 10000 })
  else toast.success(t('Modpack ausgepackt.'))
}

export const backupKeep = (w: Server) => w.backupKeep ?? 10
export const keptText = (w: Server) => backupKeep(w) === 0 ? t('alle bleiben') : backupKeep(w) === 1 ? t('nur das neueste bleibt') : t('letzte {n} bleiben', { n: backupKeep(w) })
