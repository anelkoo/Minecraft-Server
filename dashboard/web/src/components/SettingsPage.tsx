// #/settings: everything about the own account and how this browser shows the dashboard.
import { useContext, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { api } from '@/lib/api'
import { ProviderIcon } from '@/components/ProviderIcon'
import { lang, t, tr } from '@/lib/i18n'
import { addPasskey, passkeysWork } from '@/lib/passkey'
import { chooseLang, ProvidersContext, toggleCalm, useMe } from '@/lib/session'

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="grid content-start gap-4 rounded-xl border bg-card p-4 sm:p-5">
    <h2 className="font-semibold">{title}</h2>{children}
  </section>
)
const Row = ({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex min-h-11 flex-wrap items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2">{icon}{label}</span>{children}</div>
)

export function SettingsPage({ dark, setDark }: { dark: boolean; setDark: (dark: boolean) => void }) {
  const me = useMe()
  const providers = useContext(ProvidersContext)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState('')
  const [totp, setTotp] = useState<{ secret: string; uri: string; qr: string } | null>(null) // a key being set up, not on yet
  const [codes, setCodes] = useState<string[] | null>(null) // recovery codes, shown once right after turning it on

  async function setUpTotp() {
    const key = await api<{ secret: string; uri: string }>('/api/me/totp/options', { method: 'POST' })
    const { toDataURL } = await import('qrcode') // only loaded here, not for every page
    setTotp({ ...key, qr: await toDataURL(key.uri, { width: 176, margin: 0 }) })
  }
  const calm = document.documentElement.classList.contains('calm')

  /** Changes something about the signing in; the page reloads so it shows the new state. */
  async function change(fn: () => Promise<unknown>) {
    try { await fn(); location.reload() }
    catch (err) { setError(err instanceof DOMException ? t('Das hat mit dem Passkey nicht geklappt') : tr((err as Error).message)) }
  }

  async function setPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    try {
      await api('/api/me/password', { body: Object.fromEntries(new FormData(form)) })
      setError('')
      form.reset()
      toast.success(t('Passwort geändert'))
      if (!me.hasPassword) location.reload()
    } catch (err) { setError(tr((err as Error).message)) }
  }

  /** The name typed into a passkey form. */
  const typed = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); return String(new FormData(e.currentTarget).get('name') ?? '') }

  return <>
    <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-[26px]">{t('Einstellungen')}</h1>
    {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card title={t('Passwort')}>
        <form onSubmit={setPassword} className="grid gap-4">
          <input type="text" name="username" autoComplete="username" value={me.name} readOnly hidden />
          {me.hasPassword
            ? <div className="grid gap-1.5">
              <Label htmlFor="old">{t('Bisheriges Passwort')}</Label>
              <Input id="old" name="old" type="password" required autoComplete="current-password" />
            </div>
            : <p className="text-[13px] text-muted-foreground">{t('Du hast noch kein Passwort. Mit einem kommst du auch ohne den anderen Dienst rein.')}</p>}
          <div className="grid gap-1.5">
            <Label htmlFor="new">{t('Neues Passwort')}</Label>
            <Input id="new" name="password" type="password" required minLength={8} autoComplete="new-password" />
          </div>
          <Button type="submit" className="justify-self-start">{me.hasPassword ? t('Passwort ändern') : t('Passwort setzen')}</Button>
        </form>
      </Card>

      {providers.length > 0 && <Card title={t('Anmeldung mit anderen Diensten')}>
        {providers.map(p => <Row key={p.id} icon={<ProviderIcon id={p.id} />} label={me.logins.includes(p.id) ? t('{name}-Konto verknüpft', p) : t('Kein {name}-Konto verknüpft', p)}>
          {me.logins.includes(p.id)
            ? <Button variant="outline" size="sm" onClick={() => change(() => api(`/api/me/logins/${p.id}`, { method: 'DELETE' }))}>{t('Verknüpfung lösen')}</Button>
            : <Button variant="outline" size="sm" asChild><a href={`/api/oauth/${p.id}/start`}>{t('Mit {name} verknüpfen', p)}</a></Button>}
        </Row>)}
      </Card>}

      <Card title={t('Passkeys')}>
        <p className="text-[13px] text-muted-foreground">{t('Anmelden mit Fingerabdruck, Gesicht oder Windows Hello. Ein Passkey gilt nur für die Adresse, unter der du ihn anlegst.')}</p>
        {!passkeysWork() && <p className="text-[13px] text-muted-foreground">{t('Unter dieser Adresse gehen keine Passkeys. Nimm localhost oder eine HTTPS-Adresse mit Namen.')}</p>}
        <Row label={t('Angelegte Passkeys: {n}', { n: me.passkeys.length })}>
          {me.passkeys.length > 1 && <Button variant="outline" size="sm" onClick={() => change(() => api('/api/me/passkeys', { method: 'DELETE' }))}>{t('Alle entfernen')}</Button>}
        </Row>
        {me.passkeys.length > 0 && <ul className="grid divide-y border-y">
          {me.passkeys.map(k => {
            const name = k.name || t('Passkey ohne Namen')
            return <li key={k.id} className="py-2">
              {renaming === k.id
                ? <form className="flex flex-wrap gap-2" onSubmit={e => { const to = typed(e); change(() => api(`/api/me/passkeys/${k.id}`, { method: 'POST', body: { name: to } })) }}>
                  <Input name="name" aria-label={t('Name des Passkeys')} defaultValue={k.name} maxLength={40} autoFocus className="min-w-0 flex-1" />
                  <Button type="submit">{t('Speichern')}</Button>
                  <Button type="button" variant="outline" onClick={() => setRenaming('')}>{t('Abbrechen')}</Button>
                </form>
                : <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                  <span className="grid min-w-0"><span className="break-words">{name}</span>
                    <span className="text-[13px] text-muted-foreground">{k.rpId}{k.created > 0 && ` · ${new Date(k.created).toLocaleDateString(lang)}`}</span></span>
                  <span className="flex gap-2">
                    <Button variant="outline" size="sm" aria-label={`${t('Umbenennen')}: ${name}`} onClick={() => setRenaming(k.id)}>{t('Umbenennen')}</Button>
                    <Button variant="outline" size="sm" aria-label={`${t('Entfernen')}: ${name}`} onClick={() => change(() => api(`/api/me/passkeys/${k.id}`, { method: 'DELETE' }))}>{t('Entfernen')}</Button>
                  </span>
                </div>}
            </li>
          })}
        </ul>}
        {passkeysWork() && <form className="flex flex-wrap gap-2" onSubmit={e => { const name = typed(e); change(() => addPasskey(me.name, name)) }}>
          <Input name="name" aria-label={t('Name des Passkeys')} placeholder={t('Name, z. B. Laptop')} maxLength={40} className="min-w-48 flex-1" />
          <Button type="submit">{t('Passkey hinzufügen')}</Button>
        </form>}
      </Card>

      <Card title={t('Zwei-Faktor-Anmeldung')}>
        <p className="text-[13px] text-muted-foreground">{t('Nach dem Passwort fragt die Anmeldung nach einem Code aus einer Authenticator-App. Passkeys und andere Dienste brauchen keinen.')}</p>
        {codes
          ? <div className="grid gap-3">
            <p className="text-sm">{t('Ist an. Bewahre diese Wiederherstellungscodes sicher auf: Ist das Handy weg, ersetzt jeder einmal den Code aus der App. Sie werden nur jetzt angezeigt.')}</p>
            <ul aria-label={t('Wiederherstellungscodes')} className="grid select-all grid-cols-2 gap-x-6 gap-y-1 justify-self-start rounded-md border bg-muted px-3 py-2 font-mono text-sm tracking-wider">{codes.map(c => <li key={c}>{c}</li>)}</ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild><a download="mcserver-wiederherstellungscodes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`McServer – ${me.name}\n\n${codes.join('\n')}\n`)}`}>{t('Herunterladen')}</a></Button>
              {/* the clipboard only exists on localhost and HTTPS */}
              {navigator.clipboard && <Button variant="outline" onClick={() => navigator.clipboard.writeText(codes.join('\n')).then(() => toast.success(t('Kopiert')))}>{t('Kopieren')}</Button>}
              <Button onClick={() => location.reload()}>{t('Fertig')}</Button>
            </div>
          </div>
          : me.totp
          ? <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); const code = new FormData(e.currentTarget).get('code'); change(() => api('/api/me/totp', { method: 'DELETE', body: { code } })) }}>
            <p className="basis-full text-sm">{t('Ist an.')}</p>
            <Input name="code" aria-label={t('Code aus der App oder Wiederherstellungscode')} placeholder="123456" required autoComplete="one-time-code" maxLength={11} className="w-36" />
            <Button type="submit" variant="outline">{t('Ausschalten')}</Button>
          </form>
          : totp
            ? <form className="grid gap-3" onSubmit={e => { e.preventDefault(); const code = new FormData(e.currentTarget).get('code'); api<{ codes: string[] }>('/api/me/totp', { body: { secret: totp.secret, code } }).then(r => { setError(''); setCodes(r.codes) }, err => setError(tr(err.message))) }}>
              <p className="text-sm">{t('Scanne den QR-Code mit deiner Authenticator-App.')}</p>
              {/* white margin and dark modules in both themes, so every scanner reads it */}
              <img src={totp.qr} alt={t('QR-Code für die Authenticator-App')} width={192} height={192} className="rounded-md bg-white p-2" />
              <p className="text-sm">{t('Oder trag diesen Schlüssel ein (zeitbasiert) oder öffne auf dem Handy den Link:')}</p>
              <code className="select-all break-all rounded-md border bg-muted px-3 py-2 font-mono text-sm tracking-wider">{totp.secret.match(/.{4}/g)!.join(' ')}</code>
              <a href={totp.uri} className="justify-self-start text-sm text-primary hover:underline">{t('In der Authenticator-App öffnen')}</a>
              <div className="flex flex-wrap gap-2">
                <Input name="code" aria-label={t('Code aus der Authenticator-App')} placeholder="123456" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className="w-32" />
                <Button type="submit">{t('Einschalten')}</Button>
                <Button type="button" variant="outline" onClick={() => setTotp(null)}>{t('Abbrechen')}</Button>
              </div>
            </form>
            : <Button variant="outline" className="justify-self-start" onClick={() => setUpTotp().catch(err => setError(tr(err.message)))}>{t('Einrichten')}</Button>}
      </Card>

      <Card title={t('Darstellung')}>
        <Row label={t('Sprache')}>
          <NativeSelect aria-label={t('Sprache')} value={lang} onChange={e => chooseLang(e.target.value as 'de' | 'en')}>
            <NativeSelectOption value="de">Deutsch</NativeSelectOption>
            <NativeSelectOption value="en">English</NativeSelectOption>
          </NativeSelect>
        </Row>
        <Row label={t('Design')}>
          <NativeSelect aria-label={t('Design')} value={dark ? 'dark' : 'light'} onChange={e => setDark(e.target.value === 'dark')}>
            <NativeSelectOption value="dark">{t('Dunkel')}</NativeSelectOption>
            <NativeSelectOption value="light">{t('Hell')}</NativeSelectOption>
          </NativeSelect>
        </Row>
        <Row label={t('Effekte')}>
          <NativeSelect aria-label={t('Effekte')} value={calm ? 'off' : 'on'} onChange={e => toggleCalm(e.target.value === 'off')}>
            <NativeSelectOption value="on">{t('Mit Effekten')}</NativeSelectOption>
            <NativeSelectOption value="off">{t('Schlichte Ansicht')}</NativeSelectOption>
          </NativeSelect>
        </Row>
      </Card>
    </div>
  </>
}
