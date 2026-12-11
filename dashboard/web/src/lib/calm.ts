// Plain view or effects, kept in a cookie like the language (and in the account, see auth).
export const calmCookie = () => document.cookie.match(/(?:^|; )calm=([01])/)?.[1]
export const setCalm = (calm: boolean) => { document.cookie = `calm=${calm ? 1 : 0}; path=/; max-age=31536000; SameSite=Lax` }

// The choice used to live in localStorage; take it over once.
const old = localStorage.getItem('calm')
if (old !== null) {
  if (calmCookie() === undefined) setCalm(old === '1')
  localStorage.removeItem('calm')
}
