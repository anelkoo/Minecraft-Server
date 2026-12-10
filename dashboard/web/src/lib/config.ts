// Which folder or files hold a mod's or plugin's config. No imports, so the server tests can load it.
type Entry = { name: string; dir: boolean }

/** "FerriteCore", "ferrite-core" and "ferritecore.toml" are meant to find each other. */
export const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Where "edit config" leads. Plugins keep their own folder plugins/<Name>/, mods put files and folders
 * starting with their name into config/. `found: false` = nothing matches, the plain folder is opened.
 * `entries` = what is in plugins/ or config/.
 */
export function findConfig(entries: Entry[], mod: { slug: string; title: string }, plugin: boolean) {
  const root = plugin ? 'plugins' : 'config'
  const among = plugin ? entries.filter(e => e.dir) : entries
  // The slug first: titles are often long ("YetAnotherConfigLib (YACL)").
  for (const key of [mod.slug, mod.title].map(squash).filter(Boolean)) {
    const hits = among.filter(e => squash(e.name).startsWith(key))
    if (!hits.length) continue
    if (!plugin) return { dir: root, filter: key, found: true }
    const one = hits.find(e => squash(e.name) === key) ?? (hits.length === 1 ? hits[0] : undefined)
    return one ? { dir: `${root}/${one.name}`, filter: '', found: true } : { dir: root, filter: key, found: true }
  }
  return { dir: root, filter: '', found: false }
}
