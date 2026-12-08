import { useEffect, useState } from 'react'
import { Leaf, Plus, Sparkles } from 'lucide-react'
import { Button as GlassButton, GlassSystemProvider } from 'open-glass-ui'
import { Toaster } from '@/components/ui/sonner'
import { motion } from 'motion/react'
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern'
import { AnimatedGradientText } from '@/components/ui/animated-gradient-text'
import { ScrollProgress } from '@/components/ui/scroll-progress'
import { ConfirmHost, GrassBlock, StatusDot } from '@/components/bits'
import { CreateWorldDialog } from '@/components/CreateWorldDialog'
import { Playit } from '@/components/Playit'
import { Overview } from '@/components/Overview'
import { WorldDetail } from '@/components/WorldDetail'
import { useStatus } from '@/lib/api'
import { cn } from '@/lib/utils'

// Routes: #/ = overview, #/welt/<id> = one world. Same links as the old dashboard.
const routeId = () => location.hash.match(/^#\/welt\/(\w+)/)?.[1] ?? null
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
  const world = s?.worlds.find(w => w.id === id)

  useEffect(() => { if (s && id && !world) location.hash = '#/' }, [s, id, world]) // deleted world or bad link
  useEffect(() => { document.title = world ? `${world.name} · McServer` : 'McServer' }, [world])

  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
      {/* Slowly drifting colour light behind the glass. */}
      <div aria-hidden className="calm:hidden pointer-events-none fixed inset-0 -z-20 overflow-hidden *:absolute *:rounded-full *:blur-[110px] *:will-change-transform *:animate-drift motion-reduce:*:animate-none">
        <div className="-top-48 -left-32 size-[38rem] bg-[oklch(0.58_0.21_260.84/.32)]" />
        <div className="top-1/3 -right-48 size-[34rem] bg-[oklch(0.72_0.19_150/.22)] [animation-delay:-8s]" />
        <div className="-bottom-56 left-1/3 size-[30rem] bg-[oklch(0.81_0.17_75.458/.14)] [animation-delay:-16s]" />
      </div>
      <aside className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-sidebar px-4 py-2.5 md:h-screen md:flex-col md:flex-nowrap md:items-stretch md:gap-5 md:border-r md:border-b-0 md:px-3.5 md:py-5">
        <a href="#/" className="flex items-center gap-2.5 rounded-lg px-2 py-1 font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <GrassBlock /><AnimatedGradientText colorFrom="#ffffff" colorTo="oklch(0.72 0.19 150)">McServer</AnimatedGradientText>
        </a>
        <nav aria-label="Navigation" className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto md:flex">
          <NavLink href="#/" current={!id}>Übersicht</NavLink>
          <p className="mx-2.5 mt-4 mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Welten</p>
          {s?.worlds.map(w => (
            <NavLink key={w.id} href={`#/welt/${w.id}`} current={w.id === id}>
              <StatusDot status={w.status} />
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              {!!w.online && <span className="min-w-5 rounded-full bg-primary/15 px-1.5 text-center text-xs text-primary" aria-label={`${w.online} Spieler online`}>{w.online}</span>}
            </NavLink>
          ))}
          {s && !s.worlds.length && <p className="px-2.5 py-1.5 text-sm text-muted-foreground">Noch keine</p>}
        </nav>
        {/* Liquid glass button from OpenGlass UI. */}
        <GlassSystemProvider renderer="auto" motion={calm ? 'off' : 'system'} theme={{ appearance: 'dark' }}>
          <GlassButton variant="secondary" onClick={() => setCreating(true)} className="ml-auto font-semibold md:ml-0 md:w-full">
            <span className="inline-flex items-center gap-1.5"><Plus className="size-4" />Neue Welt</span>
          </GlassButton>
        </GlassSystemProvider>
        {s && <Playit s={s} />}
        <button type="button" onClick={() => { localStorage.setItem('calm', calm ? '0' : '1'); location.reload() }}
          className="hidden items-center gap-2 px-2 text-xs text-muted-foreground hover:text-foreground md:flex">
          {calm ? <Sparkles className="size-3.5" /> : <Leaf className="size-3.5" />}{calm ? 'Mit Effekten' : 'Schlichte Ansicht'}
        </button>
      </aside>

      <main className="relative min-w-0 overflow-hidden">
        <ScrollProgress className="calm:hidden h-0.5 from-[oklch(0.58_0.21_260.84)] via-white to-[oklch(0.72_0.19_150)]" />
        <AnimatedGridPattern numSquares={30} maxOpacity={0.12} duration={3} className="calm:hidden -z-10 h-[32rem] text-primary/40 [mask-image:radial-gradient(ellipse_80%_60%_at_50%_0%,white,transparent)]" />
        <div className="mx-auto w-full max-w-6xl px-4 pt-5 pb-12 md:px-10 md:pt-8">
          {s?.eula === false && (
            <p className="mb-5 rounded-xl border border-amber/25 bg-amber/10 px-4 py-3 text-amber">
              Die Minecraft-EULA ist nicht akzeptiert. Führe <code className="font-mono text-sm">scripts/install</code> erneut aus, sonst starten keine Welten.
            </p>
          )}
          {!s ? <p className="text-muted-foreground">Lade …</p>
            : world ? <WorldDetail key={world.id} s={s} w={world} />
            : <Overview s={s} onCreate={() => setCreating(true)} />}
        </div>
      </main>

      <CreateWorldDialog open={creating} onOpenChange={setCreating} />
      <ConfirmHost />
      <Toaster position="bottom-center" richColors />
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
