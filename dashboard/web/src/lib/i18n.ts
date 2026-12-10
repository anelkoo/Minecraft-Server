// German text is the key, en.ts has the English for it. {name} in a text is filled from vars.
import { useSyncExternalStore } from 'react'
import EN from './en.ts'

export type Lang = 'de' | 'en'
const browser = typeof document !== 'undefined'
// The cookie wins; without one the browser language decides, German only for German browsers.
export let lang: Lang = (browser && document.cookie.match(/(?:^|; )lang=(de|en)/)?.[1] as Lang)
  || (browser && !navigator.language.toLowerCase().startsWith('de') ? 'en' : 'de')
if (browser) document.documentElement.lang = lang

const subs = new Set<() => void>()
export function setLang(l: Lang) {
  lang = l
  if (browser) {
    document.cookie = `lang=${l}; path=/; max-age=31536000; SameSite=Lax`
    document.documentElement.lang = l
  }
  subs.forEach(f => f())
}
export const useLang = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => lang)
export const locale = () => (lang === 'en' ? 'en-GB' : 'de-DE')

const fill = (s: string, vars: object) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String((vars as Record<string, unknown>)[k]) : m))
export const t = (de: string, vars: object = {}) => fill(lang === 'en' ? EN[de] ?? de : de, vars)

// Messages from the dashboard server come in German; known ones, also with values in them, are translated here.
const templates = Object.keys(EN).filter(k => k.includes('{')).map(k => {
  const parts = k.split(/\{(\w+)\}/)
  const re = new RegExp(`^${parts.map((p, i) => (i % 2 ? '(.+?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 's')
  return { k, re, names: parts.filter((_, i) => i % 2) }
})
export function tr(msg: string) {
  if (lang === 'de') return msg
  if (EN[msg]) return EN[msg]
  for (const { k, re, names } of templates) {
    const m = msg.match(re)
    if (m) return t(k, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])))
  }
  return msg
}
