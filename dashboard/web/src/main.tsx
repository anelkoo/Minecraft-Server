import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig, MotionGlobalConfig } from 'motion/react'
import './index.css'
import App from './App.tsx'
import { AuthScreen } from './components/AuthScreen.tsx'
import { api, startStatus } from './lib/api.ts'
import { toast } from 'sonner'
import { applyPrefs, MeContext, loginOutcome, ProvidersContext, type Session } from './lib/session.ts'
import { useLang } from './lib/i18n.ts'
import { calmCookie } from './lib/calm.ts'

if (localStorage.getItem('theme') === 'light') document.documentElement.classList.remove('dark') // before the first paint

// Switching the language remounts the app, so every text is picked again (no page reload).
// Read once and taken out of the address again.
const query = new URLSearchParams(location.search)
const outcome = query.get('login') ?? '', via = query.get('with') ?? ''
if (outcome) history.replaceState(null, '', location.pathname + location.hash)

const invite = location.hash.match(/^#\/invite\/([\w-]+)/)?.[1]
const message = (session: Session) => loginOutcome(outcome, session.providers.find(p => p.id === via)?.name ?? '')

function Root({ session }: { session: Session }) {
  const key = useLang()
  if (!session.user) return <AuthScreen key={key} setup={session.setup} providers={session.providers} message={message(session)} invite={invite} />
  return <ProvidersContext.Provider value={session.providers}><MeContext.Provider value={session.user}><App key={key} /></MeContext.Provider></ProvidersContext.Provider>
}

const root = createRoot(document.getElementById('root')!)
async function boot() {
  let session: Session
  try { session = await api<Session>('/api/me') } catch { return void setTimeout(boot, 3000) } // dashboard just restarting
  if (session.user) {
    if (invite) history.replaceState(null, '', location.pathname) // already signed in: the link is not for this browser
    applyPrefs(session.user)
    startStatus()
    if (outcome) setTimeout(() => (outcome === 'linked' ? toast.success : toast.error)(message(session)), 300) // once the toaster is there
  }
  // Plain view: no motion at all, the effects themselves are hidden via the calm variant in CSS.
  if (calmCookie() === '1') {
    MotionGlobalConfig.skipAnimations = true
    document.documentElement.classList.add('calm')
  }
  root.render(
    <StrictMode>
      {/* "Reduce motion" in the system turns the animations off. */}
      <MotionConfig reducedMotion="user">
        <Root session={session} />
      </MotionConfig>
    </StrictMode>,
  )
}
boot()
