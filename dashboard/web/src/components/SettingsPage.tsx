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
