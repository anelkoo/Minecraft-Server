// playit.gg status in the sidebar: lets friends outside the LAN join.
import { ActButton } from '@/components/bits'
import { act, api, type Status } from '@/lib/api'
import { t, tr } from '@/lib/i18n'

export const connectPlayit = () => act(async () => {
  const c = await api<{ url: string }>('/api/playit/claim', { body: {} })
  window.open(c.url, '_blank', 'noopener')
})

export function Playit({ s }: { s: Status }) {
  const p = s.playit
  const badge = (cls: string, dot: string, text: string) => (
    <span className={`inline-flex h-6 items-center gap-2 rounded-full px-2.5 text-xs font-medium ${cls}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${dot}`} />{text}
    </span>
  )
  // Connected: one quiet line, nothing to do.
  if (p.connected) return (
    <p aria-live="polite" className="order-3 flex w-full items-center gap-2 px-2 md:w-auto text-xs text-muted-foreground md:order-none">
      <span aria-hidden className="size-1.5 rounded-full bg-success shadow-[0_0_8px_var(--color-success)]" />{t('Online über playit.gg')}
    </p>
  )
  return (
    <section aria-live="polite" className="order-3 flex w-full flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 text-[13px] text-muted-foreground md:order-none md:flex-col md:items-start md:p-3">
      {p.claim?.status === 'waiting' ? <>
          {badge('bg-amber/15 text-amber', 'bg-amber', t('Warte auf Bestätigung'))}
          <p>{t('Öffne')} <a className="text-primary underline-offset-4 hover:underline" href={p.claim.url} target="_blank" rel="noopener">{t('den Bestätigungslink')}</a>{t(', melde dich an und bestätige.')}</p>
        </> : <>
          {badge('bg-secondary text-muted-foreground', 'bg-muted-foreground', t('Nur im LAN'))}
          {p.claim?.error && <p className="text-destructive">{tr(p.claim.error)}</p>}
          <ActButton variant="outline" size="sm" run={connectPlayit}>{t('Für Freunde freigeben …')}</ActButton>
        </>}
    </section>
  )
}
