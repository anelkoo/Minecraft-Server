import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, type World } from '@/lib/api'
import { cn } from '@/lib/utils'

export function ConsoleTab({ w }: { w: World }) {
  const log = useRef<HTMLPreElement>(null)
  const cmd = useRef<HTMLInputElement>(null)
  const [live, setLive] = useState(false)
  // Each line gets its own span so new lines can slide in and warnings/errors get their colour.
  const append = (text: string, force = false, animate = true, cls = '') => {
    const el = log.current!
    const stick = force || el.scrollTop + el.clientHeight >= el.scrollHeight - 20
    for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      const span = document.createElement('span')
      span.textContent = line
      span.className = cn(cls || (/\b(ERROR|FATAL|Exception)\b/.test(line) ? 'text-destructive' : /\bWARN/.test(line) ? 'text-amber' : ''),
        animate && 'inline-block w-full animate-line-in motion-reduce:animate-none')
      el.append(span)
    }
    while (el.childElementCount > 3000) el.firstElementChild!.remove()
    if (stick) el.scrollTop = el.scrollHeight
  }

  // Live log; reconnects on its own, since the stream ends when the world stops or restarts.
  useEffect(() => {
    let socket: WebSocket | undefined, timer: ReturnType<typeof setTimeout>, done = false
    const connect = () => {
      const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/console/${w.id}`)
      let fresh = true
      ws.onopen = () => setLive(true)
      ws.onmessage = e => {
        if (fresh) log.current!.textContent = '' // server resends the last 300 lines; those appear without animation
        append(String(e.data).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, ''), fresh, !fresh)
        fresh = false
      }
      ws.onclose = () => { setLive(false); if (!done) timer = setTimeout(connect, 3000) }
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
      append(`› ${command}\n`, true, true, 'text-[oklch(0.7_0.15_260)]')
      if (output) append(output + '\n', true)
    } catch (err) { toast.error((err as Error).message) }
  }

  return <>
    {/* Terminal window on glass: title bar with live dot, then the log. */}
    <div className="mb-3 overflow-hidden rounded-xl border bg-card shadow-2xl shadow-black/40">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <span className="flex gap-1.5 *:size-3 *:rounded-full" aria-hidden><i className="bg-[#ff5f57]" /><i className="bg-[#febc2e]" /><i className="bg-[#28c840]" /></span>
        <span className="mx-auto font-mono text-xs text-muted-foreground">{w.name} — server.log</span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
          <span className={cn('size-1.5 rounded-full', live ? 'bg-success animate-pulse' : 'bg-muted-foreground')} />{live ? 'Live' : 'Getrennt'}
        </span>
      </div>
      <pre ref={log} tabIndex={0} aria-label="Server-Log"
        className="h-[460px] overflow-auto bg-black/85 dark:bg-black/40 p-4 font-mono text-[13px]/5 break-words whitespace-pre-wrap text-[#d7dde6] focus-visible:outline-none" />
    </div>
    <form onSubmit={send} className="group flex gap-2">
      <div className="relative flex-1">
        <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-muted-foreground transition-colors group-focus-within:text-foreground">›</span>
        <Input ref={cmd} onKeyDown={onKey} placeholder="Befehl, z.B. time set day" autoComplete="off" aria-label="Befehl"
          className="h-9 pl-7 font-mono transition-shadow focus-visible:shadow-[0_0_0_4px_oklch(0.58_0.21_260.84/.25)]" />
      </div>
      <Button type="submit" className="h-9">Senden</Button>
    </form>
    <p className="mt-2 text-[13px] text-muted-foreground">Befehle ohne / eingeben. Geht nur, wenn die Welt läuft.</p>
  </>
}
