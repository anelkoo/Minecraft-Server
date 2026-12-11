// Small shared pieces: status badge, stat tile, action button, confirm dialog.
import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MagicCard } from '@/components/ui/magic-card'
import { NumberTicker } from '@/components/ui/number-ticker'
import { AnimatedShinyText } from '@/components/ui/animated-shiny-text'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { STATUS, type Server } from '@/lib/api'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export const GrassBlock = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('block size-6 shrink-0 rounded-md bg-[linear-gradient(var(--color-grass)_0_38%,var(--color-dirt)_38%)] shadow-[inset_0_-2px_0_rgb(0_0_0/.25)]', className)} />
)

/** Lets an address wrap after its dots and colon instead of in the middle of a word. */
export const breakable = (s: string) => s.split(/(?<=[.:])/).flatMap((p, i) => i ? [<wbr key={i} />, p] : [p])

const tone = (s: Server['status']) => (s === 'running' ? 'ok' : s === 'stopped' ? 'off' : 'busy')

/** Coloured dot; pulses while the server runs. */
export function StatusDot({ status, className }: { status: Server['status']; className?: string }) {
  const tn = tone(status)
  return (
    <span aria-hidden className={cn('relative flex size-2 shrink-0', className)}>
      {tn === 'ok' && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />}
      <span className={cn('relative inline-flex size-2 rounded-full', tn === 'ok' ? 'bg-success' : tn === 'busy' ? 'bg-amber' : 'bg-muted-foreground')} />
    </span>
  )
}

export function StatusBadge({ status }: { status: Server['status'] }) {
  const tn = tone(status)
  return (
    <span className={cn('inline-flex h-6 items-center gap-2 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
      tn === 'ok' ? 'bg-success/15 text-success' : tn === 'busy' ? 'bg-amber/15 text-amber' : 'bg-secondary text-muted-foreground')}>
      <StatusDot status={status} className="size-1.5 [&>span]:size-1.5" />{tn === 'ok' ? <AnimatedShinyText className="mx-0 text-success/80 via-white/90">{STATUS()[status]}</AnimatedShinyText> : STATUS()[status]}
    </span>
  )
}

/** Where a starting server is. Without a real percentage the bar sits in the middle of its step. */
export function StartProgress({ progress }: { progress: Server['progress'] }) {
  if (!progress) return null
  const phases = ['image', 'download', 'mods', 'world']
  const step = phases.indexOf(progress.phase)
  const label = [t('Image wird geladen'), t('Server wird heruntergeladen'), t('Mods werden geladen'), t('Welt wird erzeugt')][step]
  const done = Math.round(((step + (progress.percent ?? 50) / 100) / phases.length) * 100)
  return (
    <div className="grid gap-1.5 text-[13px] text-muted-foreground">
      <span aria-live="polite">{label}{progress.percent !== undefined && ` · ${progress.percent} %`}</span>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} className="h-1.5 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-amber transition-[width] duration-700" style={{ width: `${done}%` }} />
      </div>
    </div>
  )
}

/** Stat tile with a spotlight; numbers count to their new value. */
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <MagicCard className="rounded-xl" gradientColor="oklch(1 0 0 / .06)" gradientFrom="oklch(0.58 0.21 260.84)" gradientTo="oklch(0.72 0.19 150)">
      <div className="grid gap-1 px-4.5 py-4">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tracking-tight tabular-nums">
          {typeof value === 'number' ? <NumberTicker value={value} className="text-foreground" /> : value}
        </span>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
      </div>
    </MagicCard>
  )
}

/** Search field with an ✕ that empties it (Escape does the same) and puts the cursor back in. */
export function SearchInput({ value, onValue, className, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: string; onValue: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const clear = () => { onValue(''); ref.current?.focus() }
  return (
    <div className={cn('relative', className)}>
      <Input {...props} ref={ref} value={value} onChange={e => onValue(e.target.value)} className="h-9 pr-10"
        onKeyDown={e => { if (e.key === 'Escape' && value) { e.preventDefault(); clear() } }} />
      {/* The ::before makes the tap target 44 px, more than the field is high. */}
      {value && <button type="button" onClick={clear} aria-label={t('Suche leeren')}
        className="absolute top-1/2 right-0.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground before:absolute before:-inset-1.5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        <X className="size-4" />
      </button>}
    </div>
  )
}

/** Button that disables itself while its async action runs. */
export function ActButton({ run, ...props }: Omit<ComponentProps<typeof Button>, 'onClick'> & { run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return <Button {...props} disabled={busy || props.disabled} onClick={async () => { setBusy(true); try { await run() } finally { setBusy(false) } }} />
}

// ---- confirm(): a promise-based dialog, rendered once by <ConfirmHost /> ----
/** `toggle` = an extra switch (off at first); while it is on, `warning` replaces the text and the button turns solid red. */
type Ask = { title: string; text: string; ok: string; danger?: boolean; toggle?: { label: string; warning: string; onChange: (on: boolean) => void }; input?: { label: string; type?: 'password'; onChange: (value: string) => void } }
let show: ((a: Ask & { resolve: (v: boolean) => void }) => void) | undefined
export const confirm = (a: Ask) => new Promise<boolean>(resolve => show?.({ ...a, resolve }))

export function ConfirmHost() {
  const [ask, setAsk] = useState<(Ask & { resolve: (v: boolean) => void }) | null>(null)
  const [on, setOn] = useState(false)
  show = a => { setOn(false); setAsk(a) }
  const close = (v: boolean) => { ask?.resolve(v); setAsk(null) }
  return (
    // A Dialog, not an AlertDialog: a click outside and Escape both mean "cancel".
    <Dialog open={!!ask} onOpenChange={o => !o && close(false)}>
      <DialogContent role="alertdialog" showCloseButton={false} onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-cancel]')?.focus() }}>
        <DialogHeader>
          <DialogTitle>{ask?.title}</DialogTitle>
          <DialogDescription className="max-h-[50vh] overflow-y-auto whitespace-pre-line">{on ? ask?.toggle?.warning : ask?.text}</DialogDescription>
        </DialogHeader>
        {ask?.toggle && <Label className="min-h-11 gap-3 font-normal">
          <Switch checked={on} onCheckedChange={v => { setOn(v); ask.toggle!.onChange(v) }} />{ask.toggle.label}
        </Label>}
        {ask?.input && <Label className="grid gap-1.5 text-[13px] font-normal text-muted-foreground">{ask.input.label}
          <Input type={ask.input.type} maxLength={100} onChange={e => ask.input!.onChange(e.target.value)} />
        </Label>}
        <DialogFooter>
          {/* Cancel has the focus, so Enter never flips the switch or deletes anything. */}
          <Button data-cancel variant="outline" onClick={() => close(false)}>{t('Abbrechen')}</Button>
          <Button variant={ask?.danger ? 'destructive' : 'default'} onClick={() => close(true)}
            className={on ? 'bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive dark:hover:bg-destructive/90' : ''}>{ask?.ok}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
