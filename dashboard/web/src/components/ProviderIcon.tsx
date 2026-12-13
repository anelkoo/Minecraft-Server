// The logos of the sign-in services, in the text colour. The paths come from Simple Icons (CC0).
import { siDiscord, siGithub, siGoogle, siSteam } from 'simple-icons'

const PATHS: Record<string, string> = { google: siGoogle.path, github: siGithub.path, discord: siDiscord.path, steam: siSteam.path }

export const ProviderIcon = ({ id }: { id: string }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="size-4"><path d={PATHS[id]} /></svg>
)
