import { useContext, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { t, tr } from '@/lib/i18n'
import { ProvidersContext, useMe } from '@/lib/session'

export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [error, setError] = useState('')
  const providers = useContext(ProvidersContext)
  const me = useMe()

  async function unlink(provider: string) {
    try { await api(`/api/me/logins/${provider}`, { method: 'DELETE' }); location.reload() }
    catch (err) { setError(tr((err as Error).message)) }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const body = Object.fromEntries(new FormData(e.currentTarget))
    try {
      await api('/api/me/password', { body })
      setError('')
      onOpenChange(false)
      toast.success(t('Passwort geändert'))
    } catch (err) { setError(tr((err as Error).message)) }
  }

  return (
    <Dialog open={open} onOpenChange={o => { setError(''); onOpenChange(o) }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t('Passwort ändern')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="old">{t('Bisheriges Passwort')}</Label>
            <Input id="old" name="old" type="password" required autoComplete="current-password" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new">{t('Neues Passwort')}</Label>
            <Input id="new" name="password" type="password" required minLength={8} autoComplete="new-password" />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit">{t('Passwort ändern')}</Button>
        </form>
        {providers.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
          <span>{me.logins.includes(p.id) ? t('{name}-Konto verknüpft', p) : t('Kein {name}-Konto verknüpft', p)}</span>
          {me.logins.includes(p.id)
            ? <Button variant="outline" size="sm" onClick={() => unlink(p.id)}>{t('Verknüpfung lösen')}</Button>
            : <Button variant="outline" size="sm" asChild><a href={`/api/oauth/${p.id}/start`}>{t('Mit {name} verknüpfen', p)}</a></Button>}
        </div>)}
      </DialogContent>
    </Dialog>
  )
}
