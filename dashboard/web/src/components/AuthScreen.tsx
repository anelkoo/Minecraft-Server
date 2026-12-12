import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GrassBlock } from '@/components/bits'
import { api } from '@/lib/api'
import { lang, setLang, t, tr } from '@/lib/i18n'
import type { Provider } from '@/lib/session'

/** Sign in, or on the very first start create the admin. */
export function AuthScreen({ setup, providers, message }: { setup: boolean; providers: Provider[]; message: string }) {
  const [error, setError] = useState(message)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    if (setup && form.password !== form.repeat) return setError(t('Die Passwörter sind verschieden'))
    setBusy(true)
    try {
      await api(setup ? '/api/setup' : '/api/login', { body: { name: form.name, password: form.password } })
      location.reload()
    } catch (err) { setError(tr((err as Error).message)); setBusy(false) }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-2xl shadow-black/20">
        <p className="mb-4 flex items-center gap-2.5 font-semibold"><GrassBlock />McServer</p>
        <h1 className="text-xl font-semibold">{setup ? t('Admin anlegen') : t('Anmelden')}</h1>
        {setup && <p className="mt-1 text-sm text-muted-foreground">{t('Dieses Konto darf alles. Ohne Anmeldung kommt niemand mehr ins Dashboard.')}</p>}
        <form onSubmit={submit} className="mt-5 grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name">{t('Name')}</Label>
            <Input id="name" name="name" required autoFocus autoComplete="username" autoCapitalize="none" maxLength={32} className="h-11 text-base" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">{t('Passwort')}</Label>
            <Input id="password" name="password" type="password" required minLength={setup ? 8 : undefined} autoComplete={setup ? 'new-password' : 'current-password'} className="h-11 text-base" />
          </div>
          {setup && <div className="grid gap-1.5">
            <Label htmlFor="repeat">{t('Passwort wiederholen')}</Label>
            <Input id="repeat" name="repeat" type="password" required minLength={8} autoComplete="new-password" className="h-11 text-base" />
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy} className="h-11">{setup ? t('Admin anlegen') : t('Anmelden')}</Button>
        </form>
        {!setup && providers.map(p => <Button key={p.id} variant="outline" asChild className="mt-3 h-11 w-full"><a href={`/api/oauth/${p.id}/start`}>{t('Mit {name} anmelden', p)}</a></Button>)}
        <button type="button" onClick={() => setLang(lang === 'de' ? 'en' : 'de')} lang={lang === 'de' ? 'en' : 'de'}
          className="mt-3 min-h-9 text-xs text-muted-foreground hover:text-foreground">{lang === 'de' ? 'English' : 'Deutsch'}</button>
      </div>
    </main>
  )
}
