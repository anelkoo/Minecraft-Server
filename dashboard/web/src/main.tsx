import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig, MotionGlobalConfig } from 'motion/react'
import './index.css'
import App from './App.tsx'

// Plain view: no motion at all, the effects themselves are hidden via the calm variant in CSS.
if (localStorage.getItem('calm') === '1') {
  MotionGlobalConfig.skipAnimations = true
  document.documentElement.classList.add('calm')
}

if (localStorage.getItem('theme') === 'light') document.documentElement.classList.remove('dark') // before the first paint

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* "Reduce motion" in the system turns the animations off. */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
)
