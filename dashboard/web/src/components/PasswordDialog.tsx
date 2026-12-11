import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { t, tr } from '@/lib/i18n'

export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [error, setError] = useState('')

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
      </DialogContent>
    </Dialog>
  )
}
