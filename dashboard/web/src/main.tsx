import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig, MotionGlobalConfig } from 'motion/react'
import './index.css'
import App from './App.tsx'
import { AuthScreen } from './components/AuthScreen.tsx'
import { api, startStatus } from './lib/api.ts'
import { applyPrefs, MeContext, type Session } from './lib/session.ts'
import { useLang } from './lib/i18n.ts'
import { calmCookie } from './lib/calm.ts'

if (localStorage.getItem('theme') === 'light') document.documentElement.classList.remove('dark') // before the first paint

// Switching the language remounts the app, so every text is picked again (no page reload).
function Root({ session }: { session: Session }) {
  const key = useLang()
  return session.user ? <MeContext.Provider value={session.user}><App key={key} /></MeContext.Provider> : <AuthScreen key={key} setup={session.setup} />
}

const root = createRoot(document.getElementById('root')!)
async function boot() {
  let session: Session
  try { session = await api<Session>('/api/me') } catch { return void setTimeout(boot, 3000) } // dashboard just restarting
  if (session.user) {
    applyPrefs(session.user)
    startStatus()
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
