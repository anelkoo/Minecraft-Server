import { useEffect, useState } from 'react'
import { KeyRound, Languages, Leaf, LogOut, Moon, Plus, Sparkles, Sun } from 'lucide-react'
import { Button as GlassButton, GlassSystemProvider } from 'open-glass-ui'
import { Toaster } from '@/components/ui/sonner'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { motion } from 'motion/react'
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern'
import { AnimatedGradientText } from '@/components/ui/animated-gradient-text'
import { ScrollProgress } from '@/components/ui/scroll-progress'
import { ConfirmHost, GrassBlock, StatusDot } from '@/components/bits'
import { CreateServerDialog } from '@/components/CreateServerDialog'
import { Playit } from '@/components/Playit'
import { Overview } from '@/components/Overview'
import { ServerDetail } from '@/components/ServerDetail'
import { useStatus } from '@/lib/api'
import { lang, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { PasswordDialog } from '@/components/PasswordDialog'
import { UsersPage } from '@/components/UsersPage'
import { chooseLang, signOut, toggleCalm, useMe } from '@/lib/session'

// Routes: #/ = overview, #/server/<id> = one server. Same links as the old dashboard.
const routeId = () => location.hash.match(/^#\/(?:server|welt)\/(\w+)/)?.[1] ?? null
function useRoute() {
  const [id, setId] = useState(routeId)
  useEffect(() => {
    const on = () => { setId(routeId()); scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return id
}

function useUsersRoute() {
  const [on, setOn] = useState(() => location.hash === '#/users')
  useEffect(() => {
    const change = () => setOn(location.hash === '#/users')
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  return on
}

export default function App() {
  const me = useMe()
  const s = useStatus()
  const id = useRoute()
  const [creating, setCreating] = useState(false)
  const [password, setPassword] = useState(false)
  const calm = document.documentElement.classList.contains('calm')
  // Dark is the default; the choice is kept per browser.
  const [dark, setDark] = useState(() => localStorage.getItem('theme') !== 'light')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])
  const server = s?.servers.find(w => w.id === id)
  const users = useUsersRoute() && me.isAdmin

  useEffect(() => { if (s && id && !server) location.hash = '#/' }, [s, id, server]) // deleted server or bad link
  useEffect(() => { document.title = server ? `${server.name} · McServer` : 'McServer' }, [server])

  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
      {/* Colour lights that wander around behind the glass, each on its own path. */}
      <div aria-hidden className="calm:hidden pointer-events-none fixed inset-0 -z-20 overflow-hidden">
        <div className="blob -top-[min(10rem,20vw)] -left-[min(8rem,15vw)] size-[min(40rem,60vw)]" />
        <div className="blob top-1/4 -right-[min(10rem,18vw)] size-[min(36rem,55vw)]" />
        <div className="blob -bottom-[min(12rem,22vw)] left-1/4 size-[min(34rem,52vw)]" />
        <div className="blob top-1/2 left-1/2 size-[min(28rem,45vw)]" />
      </div>
      <aside className="sticky top-0 z-10 flex flex-wrap items-center gap-x-1 gap-y-2 border-b bg-sidebar px-4 py-2.5 md:h-screen md:flex-col md:flex-nowrap md:items-stretch md:gap-5 md:border-r md:border-b-0 md:px-3.5 md:py-5">
        <a href="#/" className="flex items-center gap-2.5 rounded-lg px-2 py-1 font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <GrassBlock /><AnimatedGradientText colorFrom="var(--color-foreground)" colorTo="oklch(0.72 0.19 150)">McServer</AnimatedGradientText>
        </a>
        <nav aria-label={t('Navigation')} className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto md:flex">
          <NavLink href="#/" current={!id && !users}>{t('Übersicht')}</NavLink>
          {me.isAdmin && <NavLink href="#/users" current={users}>{t('Nutzer und Rollen')}</NavLink>}
          <p className="mx-2.5 mt-4 mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t('Server')}</p>
          {s?.servers.map(w => (
            <NavLink key={w.id} href={`#/server/${w.id}`} current={w.id === id}>
              <StatusDot status={w.status} />
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              {!!w.online && <span className="min-w-5 rounded-full bg-primary/15 px-1.5 text-center text-xs text-primary" aria-label={t('{n} Spieler online', { n: w.online })}>{w.online}</span>}
            </NavLink>
          ))}
          {s && !s.servers.length && <p className="px-2.5 py-1.5 text-sm text-muted-foreground">{t('Noch keine')}</p>}
        </nav>
        {/* Liquid glass button from OpenGlass UI. */}
        <div className="order-1 ml-auto md:order-none md:ml-0">
        {me.isAdmin && <GlassSystemProvider renderer="auto" motion={calm ? 'off' : 'system'} theme={{ appearance: dark ? 'dark' : 'light' }}>
          <GlassButton variant="secondary" onClick={() => setCreating(true)} className="font-semibold md:w-full">
            <span className="flex items-center gap-1.5"><Plus className="size-4" /><span className="max-md:sr-only">{t('Neuer Server')}</span></span>
          </GlassButton>
        </GlassSystemProvider>}
        </div>
        {/* Phones have no server list in the sidebar; this picker takes its place. */}
        {s && <NativeSelect aria-label={t('Server wählen')} value={users ? 'users' : server ? server.id : ''} className="order-4 w-full basis-full md:hidden [&>select]:h-11 [&>select]:text-base"
          onChange={e => { const v = e.target.value; location.hash = v === 'users' ? '#/users' : v ? `#/server/${v}` : '#/' }}>
          <NativeSelectOption value="">{t('Übersicht')}</NativeSelectOption>
          {me.isAdmin && <NativeSelectOption value="users">{t('Nutzer und Rollen')}</NativeSelectOption>}
          {s.servers.map(w => <NativeSelectOption key={w.id} value={w.id}>{w.name}{w.status === 'running' ? ` · ${t('läuft')}` : ''}</NativeSelectOption>)}
        </NativeSelect>}
        {s && (me.isAdmin || s.playit.connected) && <Playit s={s} />}
        {/* View switches; on phones only the icons. */}
        <div className="order-2 flex items-center md:order-none md:flex-col md:items-stretch">
          <button type="button" onClick={() => setDark(!dark)} aria-label={dark ? t('Helles Design') : t('Dunkles Design')}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            {dark ? <Sun className="size-4 md:size-3.5" /> : <Moon className="size-4 md:size-3.5" />}<span className="hidden md:inline">{dark ? t('Helles Design') : t('Dunkles Design')}</span>
          </button>
          <button type="button" onClick={() => toggleCalm(!calm)} aria-label={calm ? t('Mit Effekten') : t('Schlichte Ansicht')}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            {calm ? <Sparkles className="size-4 md:size-3.5" /> : <Leaf className="size-4 md:size-3.5" />}<span className="hidden md:inline">{calm ? t('Mit Effekten') : t('Schlichte Ansicht')}</span>
          </button>
          {/* Names the other language in that language, so it can be found without reading this one. */}
          <button type="button" onClick={() => chooseLang(lang === 'de' ? 'en' : 'de')} lang={lang === 'de' ? 'en' : 'de'} aria-label={lang === 'de' ? 'Switch to English' : 'Auf Deutsch umstellen'}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            <Languages className="size-4 md:size-3.5" /><span className="hidden md:inline">{lang === 'de' ? 'English' : 'Deutsch'}</span>
          </button>
          <button type="button" onClick={() => setPassword(true)} aria-label={t('Passwort ändern')}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            <KeyRound className="size-4 md:size-3.5" /><span className="hidden md:inline">{t('Passwort ändern')}</span>
          </button>
          <button type="button" onClick={signOut} aria-label={t('Abmelden')}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            <LogOut className="size-4 md:size-3.5" /><span className="hidden min-w-0 truncate md:inline">{t('Abmelden')} ({me.name})</span>
          </button>
        </div>
      </aside>

      <main className="relative min-w-0 overflow-clip">
        <ScrollProgress className="calm:hidden h-0.5 from-[oklch(0.58_0.21_260.84)] via-foreground to-[oklch(0.72_0.19_150)]" />
        <AnimatedGridPattern numSquares={30} maxOpacity={0.12} duration={3} className="calm:hidden -z-10 h-[32rem] text-primary/40 [mask-image:radial-gradient(ellipse_80%_60%_at_50%_0%,white,transparent)]" />
        <div className="mx-auto w-full max-w-6xl px-4 pt-5 pb-12 md:px-10 md:pt-8">
          {s?.eula === false && (
            <p className="mb-5 rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-amber">
              {t('Die Minecraft-EULA ist nicht akzeptiert. Führe')} <code className="font-mono text-sm">scripts/install</code> {t('erneut aus, sonst starten keine Server.')}
            </p>
          )}
          {users ? <UsersPage />
            : !s ? <p className="text-muted-foreground">{t('Lade …')}</p>
            : server ? <ServerDetail key={server.id} s={s} w={server} />
            : <Overview s={s} onCreate={() => setCreating(true)} />}
        </div>
      </main>

      <CreateServerDialog open={creating} onOpenChange={setCreating} />
      <PasswordDialog open={password} onOpenChange={setPassword} />
      <ConfirmHost />
      <Toaster position="bottom-center" richColors theme={dark ? 'dark' : 'light'} />
    </div>
  )
}

function NavLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <a href={href} aria-current={current ? 'page' : undefined}
      className={cn('relative flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        current && 'text-foreground')}>
      {/* The highlight slides to the current page. */}
      {current && <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-lg bg-sidebar-accent shadow-[inset_2px_0_0_var(--color-primary)]" transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }} />}
      {children}
    </a>
  )
}
