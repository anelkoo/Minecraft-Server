import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Copy } from 'lucide-react'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { BlurFade } from '@/components/ui/blur-fade'
import { ShineBorder } from '@/components/ui/shine-border'
import { TextAnimate } from '@/components/ui/text-animate'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ActButton, breakable, StartProgress, Stat, StatusBadge } from '@/components/bits'
import { PowerButtons } from '@/components/Overview'
import { connectPlayit } from '@/components/Playit'
import { ConsoleTab } from '@/components/tabs/ConsoleTab'
import { LogsTab } from '@/components/tabs/LogsTab'
import { FilesTab } from '@/components/tabs/FilesTab'
import { PlayersTab } from '@/components/tabs/PlayersTab'
import { ModsTab } from '@/components/tabs/ModsTab'
import { BackupsTab } from '@/components/tabs/BackupsTab'
import { SettingsTab } from '@/components/tabs/SettingsTab'
import { useMe } from '@/lib/session'
import { LOADERS, MODES, may, type Area, act, api, checkFirst, copy, filesDir, keptText, lanAddr, loaderOf, plugins, versionText, type Status, type Server } from '@/lib/api'
import { t, tr } from '@/lib/i18n'
import { leave } from '@/lib/unsaved'

// The add-ons tab is named after what the server's software loads; its key stays "mods".
const TABS = (w: Server) => {
  const addons = { mods: t('Mods'), plugins: t('Plugins'), hybrid: t('Mods & Plugins'), none: t('Pakete') }[LOADERS[loaderOf(w)].kind]
  return { console: t('Konsole'), logs: t('Logs'), players: t('Spieler'), mods: addons, files: t('Dateien'), backups: t('Backups'), settings: t('Einstellungen') }
}

// Which right a tab belongs to.
const AREA: Record<string, Area> = { console: 'console', logs: 'logs', players: 'players', mods: 'mods', files: 'files', backups: 'backups', settings: 'settings' }

export function ServerDetail({ s, w }: { s: Status; w: Server }) {
  // A …/files link opens that tab, otherwise the one used last.
  const [tab, setTab] = useState(() => filesDir() !== null ? 'files' : (localStorage.getItem('tab') ?? 'console') in TABS(w) ? localStorage.getItem('tab')! : 'console')
  // Only the tabs the user may read; the remembered one may not be among them.
  const tabs = Object.entries(TABS(w)).filter(([k]) => may(w, AREA[k], 'read'))
  const open = tabs.some(([k]) => k === tab) ? tab : tabs[0]?.[0]
  // Without the right to change, everything in the tab is switched off at once.
  const readOnly = !!open && !may(w, AREA[open])
  const select = async (k: string) => {
    if (k === tab || !await leave()) return
    setTab(k)
    localStorage.setItem('tab', k)
    if (k !== 'files' && filesDir() !== null) history.replaceState(null, '', `#/server/${w.id}`)
  }
  // The seven tabs scroll sideways on narrow screens; the open one is kept in view without moving the page.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const center = () => {
      const bar = list.current, on = bar?.querySelector<HTMLElement>('[data-state=active]')
      if (bar && on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2
    }
    center()
    document.fonts.ready.then(center) // the tabs are wider once the web font is there
  }, [tab])
  useEffect(() => {
    const on = () => { if (filesDir() !== null) setTab('files') }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return (
    <BlurFade>
      <a href="#/" className="mb-4 inline-flex items-center text-sm text-primary md:hidden"><ChevronLeft className="size-4" />{t('Übersicht')}</a>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <TextAnimate as="h1" animation="blurInUp" by="character" once className="text-2xl font-semibold tracking-tight md:text-[26px]">{w.name}</TextAnimate>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm text-muted-foreground">
            <StatusBadge status={w.status} /><span>{MODES()[w.settings.mode] ?? w.settings.mode}</span><span>Port {w.port}</span>
          </p>
        </div>
        <div className="flex gap-2"><PowerButtons w={w} /></div>
      </header>
      {w.progress && <div className="mb-6 max-w-md"><StartProgress progress={w.progress} /></div>}
      {w.error && <p role="alert" className="mb-5 rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-amber">{t('Letzter Fehler: {error}', { error: tr(w.error) })}</p>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('Spieler online')} value={w.online ?? '–'} sub={t('von max. {n}', { n: w.settings.maxPlayers })} />
        <Stat label={t('Arbeitsspeicher')} value={w.memory} />
        <Stat label={t('Version')} value={versionText(w)} sub={LOADERS[loaderOf(w)].kind === 'none' ? `${[...(w.extras ?? []), ...(w.ownPacks ?? [])].filter(e => e.type === 'datapack').length} ${t('Datenpakete')}` : `${w.mods.length} ${plugins(loaderOf(w)) ? 'Plugins' : 'Mods'}`} />
        <Stat label={t('Backups')} value={w.backups} sub={keptText(w)} />
      </div>

      <Addresses s={s} w={w} />

      {open && <Tabs value={open} onValueChange={select}>
        <TabsList ref={list} className="relative max-w-full justify-start gap-1 rounded-xl border bg-card p-1 group-data-horizontal/tabs:h-auto max-md:w-full overflow-x-auto [scrollbar-width:none]">
          {/* The active pill slides from tab to tab. */}
          {tabs.map(([k, v]) => <TabsTrigger key={k} value={k} className="h-auto min-h-11 flex-none rounded-lg px-3.5 text-[15px] data-active:bg-transparent data-active:text-primary-foreground data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent dark:data-active:text-primary-foreground">
            {open === k && <motion.span layoutId="tab-pill" layoutScroll className="absolute inset-0 rounded-lg bg-primary shadow-sm" transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }} />}
            <span className="relative">{v}</span>
          </TabsTrigger>)}
        </TabsList>
        {/* Only the open tab is mounted, so the console socket closes when you leave it. */}
        <TabsContent value={open} className="pt-4">
          {readOnly && open !== 'logs' && <p className="mb-3 rounded-xl border bg-card px-4 py-3 text-[13px] text-muted-foreground">{t('Du hast hier nur Leserechte.')}</p>}
          {/* The console and the file browser switch off their own parts: scrolling and folders must keep working. */}
          <fieldset disabled={readOnly && !['console', 'logs', 'files'].includes(open)} className="min-w-0">
            {open === 'console' ? <ConsoleTab w={w} />
              : open === 'logs' ? <LogsTab w={w} />
              : open === 'players' ? <PlayersTab w={w} />
              : open === 'mods' ? <ModsTab w={w} openFiles={link => { history.replaceState(null, '', link); setTab('files') }} />
              : open === 'files' ? <FilesTab w={w} />
              : open === 'backups' ? <BackupsTab w={w} />
              : <SettingsTab w={w} />}
          </fieldset>
        </TabsContent>
      </Tabs>}
    </BlurFade>
  )
}

function Addresses({ s, w }: { s: Status; w: Server }) {
  const admin = useMe().isAdmin
  const row = (label: string, value: React.ReactNode, copyText?: string) => (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:grid-cols-[220px_minmax(0,1fr)_auto]">
      <span className="col-span-2 text-[13px] text-muted-foreground md:col-span-1">{label}</span>
      {copyText ? <span className="min-w-0 font-mono text-[15px] font-medium [overflow-wrap:anywhere] md:text-[17px]">{typeof value === 'string' ? breakable(value) : value}</span> : <span className="col-span-2 text-sm">{value}</span>}
      {copyText && <Button variant="outline" size="sm" onClick={() => copy(copyText)}><Copy />{t('Kopieren')}</Button>}
    </div>
  )
  const inet = t('Freunde von außerhalb (Internet)')
  return (
    <section className="relative mb-7 grid grid-cols-[minmax(0,1fr)] gap-3 rounded-2xl border bg-card px-5 py-4.5">
      <ShineBorder shineColor={['oklch(0.723 0.192 149.6)', 'oklch(0.9 0.12 120)']} duration={10} className="calm:hidden" />
      {row(t('Im gleichen WLAN/LAN'), lanAddr(s, w), lanAddr(s, w))}
      {w.address ? row(inet, w.address, w.address) : admin && row(inet, s.playit.connected
        ? (w.tunnelId ? t('playit.gg vergibt gerade eine Adresse …')
          : <>{t('Noch kein Tunnel.')} <ActButton size="sm" variant="outline" run={() => act(() => api(`/api/servers/${w.id}/tunnel`, { body: {} }), t('Tunnel angelegt'))}>{t('Tunnel anlegen')}</ActButton></>)
        : <ActButton size="sm" variant="outline" run={connectPlayit}>{t('Für Freunde freigeben …')}</ActButton>)}
      <p className="text-[13px] text-muted-foreground">{t('In Minecraft: Mehrspieler → Server hinzufügen → Adresse einfügen.')}</p>
      {may(w, 'mods', 'read') && <FriendsPack w={w} />}
    </section>
  )
}

// Export buttons for friends, visible on every tab of a server.
function FriendsPack({ w }: { w: Server }) {
  if (w.modpack && w.modpack !== '/data/modpack.mrpack') return (
    <p className="border-t pt-3.5 text-[13px] text-muted-foreground">
      {t('Dieser Server läuft mit einem ganzen Modpack. Deine Freunde installieren dasselbe:')}{' '}
      <a className="text-primary hover:underline" href={`https://modrinth.com/modpack/${w.modpack}`} target="_blank" rel="noopener">{t('{name} auf Modrinth', { name: w.modpack })}</a>.
    </p>
  )
  const download = async (modsOnly: boolean) => await checkFirst(w) && act(async () => {
    const r = await fetch(`/api/servers/${w.id}/friends.mrpack${modsOnly ? '?only=mods' : ''}`)
    if (!r.ok) throw new Error(tr((await r.json().catch(() => ({}))).error || t('Fehler {status}', { status: r.status })))
    const name = r.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1] ?? 'server.mrpack'
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }, t('Modpack heruntergeladen'))
  return (
    <div className="flex flex-wrap items-center gap-3 border-t pt-3.5">
      {/* Plugin and vanilla servers only have something for this if friends already have mods listed. */}
      {(['mods', 'hybrid'].includes(LOADERS[loaderOf(w)].kind) || w.clientMods.length > 0 || w.mods.some(m => m.clientToo))
        && <ActButton size="sm" variant="outline" run={() => download(true)}>{t('Nur Mods exportieren')}</ActButton>}
      <ActButton size="sm" variant="outline" className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal" run={() => download(false)}>{t('Alles exportieren (mit Shadern und Ressourcenpaketen)')}</ActButton>
      <span className="text-[13px] text-muted-foreground">{t('Für deine Freunde: in der Modrinth App oder im Prism Launcher öffnen.')}{w.jars.length ? ` ${t('Hochgeladene .jar-Dateien sind nicht dabei.')}` : ''}</span>
    </div>
  )
}
