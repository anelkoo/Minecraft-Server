import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig, MotionGlobalConfig } from 'motion/react'
import './index.css'
import App from './App.tsx'
import { useLang } from './lib/i18n.ts'
import { calmCookie } from './lib/calm.ts'

// Plain view: no motion at all, the effects themselves are hidden via the calm variant in CSS.
if (calmCookie() === '1') {
  MotionGlobalConfig.skipAnimations = true
  document.documentElement.classList.add('calm')
}

if (localStorage.getItem('theme') === 'light') document.documentElement.classList.remove('dark') // before the first paint

// Switching the language remounts the app, so every text is picked again (no page reload).
function Root() {
  return <App key={useLang()} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* "Reduce motion" in the system turns the animations off. */}
    <MotionConfig reducedMotion="user">
      <Root />
    </MotionConfig>
  </StrictMode>,
)
