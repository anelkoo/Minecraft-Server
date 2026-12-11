import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BorderBeam } from '@/components/ui/border-beam'
import { BlurFade } from '@/components/ui/blur-fade'
import { MagicCard } from '@/components/ui/magic-card'
import { TextAnimate } from '@/components/ui/text-animate'
import { ActButton, breakable, StartProgress, Stat, StatusBadge } from '@/components/bits'
import { useMe } from '@/lib/session'
import { MODES, act, api, checkFirst, copy, lanAddr, may, versionText, type Status, type Server } from '@/lib/api'
import { t, tr } from '@/lib/i18n'

export function PowerButtons({ w }: { w: Server }) {
  const disabled = !['stopped', 'running', 'starting'].includes(w.status)
  // Mods that don't fit the version would stop the start halfway, so they're reported first.
  const run = (action: string, done: string) => async () => action !== 'stop' && !(await checkFirst(w)) ? false
    : act(() => api(`/api/servers/${w.id}/${action}`, { body: {} }), done)
  if (!may(w, 'power')) return null
  return w.status === 'stopped'
    ? <ActButton disabled={disabled} run={run('start', t('Server startet. Der erste Start dauert ein paar Minuten.'))}>{t('Starten')}</ActButton>
    : <>
      <ActButton variant="outline" disabled={disabled} run={run('restart', t('Neustart läuft'))}>{t('Neu starten')}</ActButton>
      <ActButton variant="outline" disabled={disabled} run={run('stop', t('Server wird gestoppt und gesichert'))}>{t('Stoppen')}</ActButton>
    </>
}

export function Overview({ s, onCreate }: { s: Status; onCreate: () => void }) {
  const ws = s.servers
  const admin = useMe().isAdmin
  return (
    <BlurFade>
      <TextAnimate as="h1" animation="blurInUp" by="character" once className="mb-6 text-2xl font-semibold tracking-tight md:text-[26px]">{t('Übersicht')}</TextAnimate>
      {!ws.length ? (
        <div className="rounded-2xl border border-dashed px-6 py-24 text-center text-muted-foreground">
          <h2 className="mb-2 text-xl font-semibold text-foreground">{t('Noch kein Server')}</h2>
          {admin ? <>
            <p className="mb-5">{t('Leg deinen ersten Server an. Fabric ist vorausgewählt, Mods kannst du danach hinzufügen.')}</p>
            <Button onClick={onCreate}>{t('Neuen Server anlegen')}</Button>
          </> : <p>{t('Dir ist noch kein Server freigegeben. Frag den Admin.')}</p>}
        </div>
      ) : <>
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t('Server')} value={ws.length} />
          <Stat label={t('Laufen gerade')} value={ws.filter(w => w.status === 'running').length} />
          <Stat label={t('Spieler online')} value={ws.reduce((n, w) => n + (w.online ?? 0), 0)} />
          <Stat label={t('Internet-Zugang')} value={s.playit.connected ? t('Aktiv') : t('Aus')} sub={s.playit.connected ? 'playit.gg' : t('nur LAN')} />
        </div>
        <ul className="grid gap-4 md:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
          {ws.map((w, i) => {
            const [label, addr] = w.address ? [t('Internet'), w.address] : ['LAN', lanAddr(s, w)]
            return (
              <li key={w.id} className="relative h-full rounded-2xl">
                <BlurFade delay={0.06 * i} className="h-full">
                  <MagicCard className="h-full rounded-2xl" gradientColor="oklch(1 0 0 / .05)" gradientFrom="oklch(0.58 0.21 260.84)" gradientTo="oklch(0.72 0.19 150)">
                    <div className="flex h-full flex-col gap-3 p-5">
                      <div className="flex items-center justify-between">
                        <StatusBadge status={w.status} />
                        {w.online != null && <span className="text-[13px] text-muted-foreground">{t('{n} Spieler', { n: w.online })}</span>}
                      </div>
                      <h2 className="text-lg font-semibold">
                        {/* The whole card opens the server. */}
                        <a href={`#/server/${w.id}`} className="after:absolute after:inset-0 after:z-10 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50">{w.name}</a>
                      </h2>
                      <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-sm text-muted-foreground">
                        <span>{versionText(w)}</span><span>{MODES()[w.settings.mode] ?? w.settings.mode}</span><span>{w.memory} RAM</span>
                      </p>
                      <div className="relative z-20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border bg-background/60 px-3 py-2.5">
                        <span className="col-span-2 text-xs text-muted-foreground">{label}</span>
                        <span className="min-w-0 font-mono text-sm [overflow-wrap:anywhere]">{breakable(addr)}</span>
                        <Button variant="outline" size="sm" onClick={() => copy(addr)} aria-label={t('{label}-Adresse kopieren', { label })}><Copy />{t('Kopieren')}</Button>
                      </div>
                      <StartProgress progress={w.progress} />
                      {w.error && <p className="relative z-20 text-[13px] text-destructive">{tr(w.error)}</p>}
                      <div className="relative z-20 mt-auto flex gap-2 pt-1"><PowerButtons w={w} /></div>
                    </div>
                  </MagicCard>
                </BlurFade>
                {w.status === 'running' && <BorderBeam size={90} duration={6} colorFrom="oklch(0.723 0.192 149.6)" colorTo="oklch(0.9 0.1 150)" className="z-30 calm:hidden" />}
              </li>
            )
          })}
        </ul>
      </>}
    </BlurFade>
  )
}
