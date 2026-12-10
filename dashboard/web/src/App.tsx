import { useEffect, useState } from 'react'
import { Leaf, Moon, Plus, Sparkles, Sun } from 'lucide-react'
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
import { cn } from '@/lib/utils'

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

export default function App() {
  const s = useStatus()
  const id = useRoute()
  const [creating, setCreating] = useState(false)
  const calm = document.documentElement.classList.contains('calm')
  // Dark is the default; the choice is kept per browser.
  const [dark, setDark] = useState(() => localStorage.getItem('theme') !== 'light')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])
  const server = s?.servers.find(w => w.id === id)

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
      <aside className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-sidebar px-4 py-2.5 md:h-screen md:flex-col md:flex-nowrap md:items-stretch md:gap-5 md:border-r md:border-b-0 md:px-3.5 md:py-5">
        <a href="#/" className="flex items-center gap-2.5 rounded-lg px-2 py-1 font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <GrassBlock /><AnimatedGradientText colorFrom="var(--color-foreground)" colorTo="oklch(0.72 0.19 150)">McServer</AnimatedGradientText>
        </a>
        <nav aria-label="Navigation" className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto md:flex">
          <NavLink href="#/" current={!id}>Übersicht</NavLink>
          <p className="mx-2.5 mt-4 mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Server</p>
          {s?.servers.map(w => (
            <NavLink key={w.id} href={`#/server/${w.id}`} current={w.id === id}>
              <StatusDot status={w.status} />
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              {!!w.online && <span className="min-w-5 rounded-full bg-primary/15 px-1.5 text-center text-xs text-primary" aria-label={`${w.online} Spieler online`}>{w.online}</span>}
            </NavLink>
          ))}
          {s && !s.servers.length && <p className="px-2.5 py-1.5 text-sm text-muted-foreground">Noch keine</p>}
        </nav>
        {/* Liquid glass button from OpenGlass UI. */}
        <div className="order-2 md:order-none">
        <GlassSystemProvider renderer="auto" motion={calm ? 'off' : 'system'} theme={{ appearance: dark ? 'dark' : 'light' }}>
          <GlassButton variant="secondary" onClick={() => setCreating(true)} className="font-semibold md:w-full">
            <span className="inline-flex items-center gap-1.5"><Plus className="size-4" />Neuer Server</span>
          </GlassButton>
        </GlassSystemProvider>
        </div>
        {/* Phones have no server list in the sidebar; this picker takes its place. */}
        {s && <NativeSelect aria-label="Server wählen" value={server ? server.id : ''} className="order-3 min-w-0 flex-1 md:hidden [&>select]:h-9"
          onChange={e => { location.hash = e.target.value ? `#/server/${e.target.value}` : '#/' }}>
          <NativeSelectOption value="">Übersicht</NativeSelectOption>
          {s.servers.map(w => <NativeSelectOption key={w.id} value={w.id}>{w.name}{w.status === 'running' ? ' · läuft' : ''}</NativeSelectOption>)}
        </NativeSelect>}
        {s && <Playit s={s} />}
        {/* View switches; on phones only the icons. */}
        <div className="order-1 ml-auto flex items-center md:order-none md:ml-0 md:flex-col md:items-stretch">
          <button type="button" onClick={() => setDark(!dark)} aria-label={dark ? 'Helles Design' : 'Dunkles Design'}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            {dark ? <Sun className="size-4 md:size-3.5" /> : <Moon className="size-4 md:size-3.5" />}<span className="hidden md:inline">{dark ? 'Helles Design' : 'Dunkles Design'}</span>
          </button>
          <button type="button" onClick={() => { localStorage.setItem('calm', calm ? '0' : '1'); location.reload() }} aria-label={calm ? 'Mit Effekten' : 'Schlichte Ansicht'}
            className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground md:min-h-7">
            {calm ? <Sparkles className="size-4 md:size-3.5" /> : <Leaf className="size-4 md:size-3.5" />}<span className="hidden md:inline">{calm ? 'Mit Effekten' : 'Schlichte Ansicht'}</span>
          </button>
        </div>
      </aside>

      <main className="relative min-w-0 overflow-hidden">
        <ScrollProgress className="calm:hidden h-0.5 from-[oklch(0.58_0.21_260.84)] via-foreground to-[oklch(0.72_0.19_150)]" />
        <AnimatedGridPattern numSquares={30} maxOpacity={0.12} duration={3} className="calm:hidden -z-10 h-[32rem] text-primary/40 [mask-image:radial-gradient(ellipse_80%_60%_at_50%_0%,white,transparent)]" />
        <div className="mx-auto w-full max-w-6xl px-4 pt-5 pb-12 md:px-10 md:pt-8">
          {s?.eula === false && (
            <p className="mb-5 rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-amber">
              Die Minecraft-EULA ist nicht akzeptiert. Führe <code className="font-mono text-sm">scripts/install</code> erneut aus, sonst starten keine Server.
            </p>
          )}
          {!s ? <p className="text-muted-foreground">Lade …</p>
            : server ? <ServerDetail key={server.id} s={s} w={server} />
            : <Overview s={s} onCreate={() => setCreating(true)} />}
        </div>
      </main>

      <CreateServerDialog open={creating} onOpenChange={setCreating} />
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
