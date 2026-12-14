import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GrassBlock } from '@/components/bits'
import { ProviderIcon } from '@/components/ProviderIcon'
import { Fingerprint } from 'lucide-react'
import { api } from '@/lib/api'
import { lang, setLang, t, tr } from '@/lib/i18n'
import type { Provider } from '@/lib/session'
import { passkeysWork, signInWithPasskey } from '@/lib/passkey'

/** Sign in, create the first admin, or (with an invite link) create the own account. */
export function AuthScreen({ setup, providers, message, invite }: { setup: boolean; providers: Provider[]; message: string; invite?: string }) {
  const [error, setError] = useState(message)
  const [busy, setBusy] = useState(false)
  const [server, setServer] = useState('') // what the invite link is for
  const [needCode, setNeedCode] = useState(false) // the password was right, the account has a second factor
  const name = useRef<HTMLInputElement>(null)
  const creating = setup || !!invite
  useEffect(() => {
    if (invite) api<{ server: string }>(`/api/invites/${invite}`).then(r => setServer(r.server), e => setError(tr(e.message)))
  }, [invite])
  const leave = () => { history.replaceState(null, '', location.pathname); location.reload() }

  async function passkey() {
    try { await signInWithPasskey(); location.reload() }
    catch (err) { setError(err instanceof DOMException ? t('Das hat mit dem Passkey nicht geklappt') : tr((err as Error).message)) }
  }
  /** Signing up through a service needs the name first. */
  function join(provider: string) {
    if (!name.current?.reportValidity()) return
    location.href = `/api/oauth/${provider}/start?${new URLSearchParams({ invite: invite!, name: name.current.value })}`
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    if (creating && form.password !== form.repeat) return setError(t('Die Passwörter sind verschieden'))
    setBusy(true)
    try {
      const r = await api<{ code?: boolean }>(setup ? '/api/setup' : invite ? `/api/invites/${invite}/register` : '/api/login', { body: { name: form.name, password: form.password, code: form.code } })
      if (r.code) { setNeedCode(true); setError(''); setBusy(false); return }
      if (invite) leave()
      else location.reload()
    } catch (err) { setError(tr((err as Error).message)); setBusy(false) }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-2xl shadow-black/20">
        <p className="mb-4 flex items-center gap-2.5 font-semibold"><GrassBlock />McServer</p>
        <h1 className="text-xl font-semibold">{setup ? t('Admin anlegen') : invite ? t('Konto erstellen') : t('Anmelden')}</h1>
        {setup && <p className="mt-1 text-sm text-muted-foreground">{t('Dieses Konto darf alles. Ohne Anmeldung kommt niemand mehr ins Dashboard.')}</p>}
        {invite && server && <p className="mt-1 text-sm text-muted-foreground">{t('Du bist zum Server „{server}“ eingeladen.', { server })}</p>}
        <form onSubmit={submit} className="mt-5 grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">{t('Name')}</Label>
            <Input ref={name} id="name" name="name" required autoFocus autoComplete="username" autoCapitalize="none" maxLength={32} className="h-11 text-base" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">{t('Passwort')}</Label>
            <Input id="password" name="password" type="password" required minLength={creating ? 8 : undefined} autoComplete={creating ? 'new-password' : 'current-password'} className="h-11 text-base" />
          </div>
          {creating && <div className="grid gap-1.5">
            <Label htmlFor="repeat">{t('Passwort wiederholen')}</Label>
            <Input id="repeat" name="repeat" type="password" required minLength={8} autoComplete="new-password" className="h-11 text-base" />
          </div>}
          {needCode && <div className="grid gap-1.5">
            <Label htmlFor="code">{t('Code aus der Authenticator-App')}</Label>
            <Input id="code" name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className="h-11 text-base tracking-widest" />
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy} className="h-11">{setup ? t('Admin anlegen') : invite ? t('Konto erstellen') : t('Anmelden')}</Button>
        </form>
        {!setup && providers.map(p => invite
          ? <Button key={p.id} variant="outline" onClick={() => join(p.id)} className="mt-3 h-11 w-full"><ProviderIcon id={p.id} />{t('Mit {name} erstellen', p)}</Button>
          : <Button key={p.id} variant="outline" asChild className="mt-3 h-11 w-full"><a href={`/api/oauth/${p.id}/start`}><ProviderIcon id={p.id} />{t('Mit {name} anmelden', p)}</a></Button>)}
        {!creating && passkeysWork() && <Button variant="outline" onClick={passkey} className="mt-3 h-11 w-full"><Fingerprint aria-hidden className="size-4" />{t('Mit Passkey anmelden')}</Button>}
        {invite && <button type="button" onClick={leave} className="mt-3 block min-h-9 text-sm text-primary hover:underline">{t('Ich habe schon ein Konto')}</button>}
        <button type="button" onClick={() => setLang(lang === 'de' ? 'en' : 'de')} lang={lang === 'de' ? 'en' : 'de'}
          className="mt-3 min-h-9 text-xs text-muted-foreground hover:text-foreground">{lang === 'de' ? 'English' : 'Deutsch'}</button>
      </div>
    </main>
  )
}
