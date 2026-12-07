import { useEffect, useState } from 'react'
import { History, Plus } from 'lucide-react'
import { Toaster } from '@/components/ui/sonner'
import { ShimmerButton } from '@/components/ui/shimmer-button'
import { DotPattern } from '@/components/ui/dot-pattern'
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
  const world = s?.worlds.find(w => w.id === id)

  useEffect(() => { if (s && id && !world) location.hash = '#/' }, [s, id, world]) // deleted world or bad link
  useEffect(() => { document.title = world ? `${world.name} · McServer` : 'McServer' }, [world])

  return (
    <div className="min-h-screen md:grid md:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-sidebar px-4 py-2.5 md:h-screen md:flex-col md:flex-nowrap md:items-stretch md:gap-5 md:border-r md:border-b-0 md:px-3.5 md:py-5">
        <a href="#/" className="flex items-center gap-2.5 rounded-lg px-2 py-1 font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <GrassBlock />McServer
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
        <ShimmerButton onClick={() => setCreating(true)} background="var(--color-primary)" shimmerColor="#ffffff" borderRadius="10px"
          className="ml-auto h-10 gap-1.5 px-4 text-sm font-semibold text-primary-foreground md:ml-0 md:w-full">
          <Plus className="size-4" />Neue Welt
        </ShimmerButton>
        {s && <Playit s={s} />}
        <a href="/alt/" className="hidden items-center gap-2 px-2 text-xs text-muted-foreground hover:text-foreground md:flex">
          <History className="size-3.5" />Altes Dashboard
        </a>
      </aside>

      <main className="relative min-w-0 overflow-hidden">
        <DotPattern className="-z-10 text-muted-foreground/25 [mask-image:radial-gradient(ellipse_at_top,white,transparent_70%)]" />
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
      className={cn('flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        current && 'bg-sidebar-accent text-foreground shadow-[inset_2px_0_0_var(--color-primary)]')}>
      {children}
    </a>
  )
}
