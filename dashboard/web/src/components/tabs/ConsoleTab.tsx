import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type World } from '@/lib/api'

export function ConsoleTab({ w }: { w: World }) {
  const log = useRef<HTMLPreElement>(null)
  const cmd = useRef<HTMLInputElement>(null)
  const append = (text: string, force = false) => {
    const el = log.current!
    const stick = force || el.scrollTop + el.clientHeight >= el.scrollHeight - 20
    el.textContent += text
    if (el.textContent!.length > 200_000) el.textContent = el.textContent!.slice(-150_000)
    if (stick) el.scrollTop = el.scrollHeight
  }

  // Live log; reconnects on its own, since the stream ends when the world stops or restarts.
  useEffect(() => {
    let socket: WebSocket | undefined, timer: ReturnType<typeof setTimeout>, done = false
    const connect = () => {
      const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/console/${w.id}`)
      let fresh = true
      ws.onmessage = e => {
        if (fresh) { log.current!.textContent = ''; fresh = false } // server resends the last 300 lines
        append(String(e.data).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, ''))
      }
      ws.onclose = () => { if (!done) timer = setTimeout(connect, 3000) }
    }
    connect()
    return () => { done = true; clearTimeout(timer); socket?.close() }
  }, [w.id])

  // Command history like a terminal: arrow up/down, kept across reloads.
  const [history] = useState<string[]>(() => JSON.parse(localStorage.getItem('cmdHistory') || '[]'))
  const pos = useRef(history.length)
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    pos.current = Math.max(0, Math.min(history.length, pos.current + (e.key === 'ArrowUp' ? -1 : 1)))
    e.currentTarget.value = history[pos.current] ?? ''
  }
  async function send(e: React.FormEvent) {
    e.preventDefault()
    const command = cmd.current!.value.trim()
    if (!command) return
    if (history.at(-1) !== command) history.push(command)
    if (history.length > 50) history.shift()
    localStorage.setItem('cmdHistory', JSON.stringify(history))
    pos.current = history.length
    cmd.current!.value = ''
    try {
      const { output } = await api<{ output: string }>(`/api/worlds/${w.id}/command`, { body: { command } })
      append(`> ${command}\n${output ? output + '\n' : ''}`, true)
    } catch (err) { toast.error((err as Error).message) }
  }

  return <>
    <pre ref={log} tabIndex={0} aria-label="Server-Log"
      className="mb-3 h-[460px] overflow-auto rounded-xl border bg-[oklch(0.12_0.01_262)] p-4 font-mono text-[13px]/5 break-words whitespace-pre-wrap text-[#d7dde6]" />
    <form onSubmit={send} className="flex gap-2">
      <Input ref={cmd} onKeyDown={onKey} placeholder="Befehl, z.B. time set day" autoComplete="off" aria-label="Befehl" className="h-9" />
      <Button type="submit" className="h-9">Senden</Button>
    </form>
    <p className="mt-2 text-[13px] text-muted-foreground">Befehle ohne / eingeben. Geht nur, wenn die Welt läuft.</p>
  </>
}
