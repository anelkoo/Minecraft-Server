// The Minecraft head next to a player name. The one place that knows where the picture comes from.
import { useState } from 'react'

const px = (fill: string, x: number, y: number, w = 1, h = 1) => `<rect fill="${fill}" x="${x}" y="${y}" width="${w}" height="${h}"/>`
// A drawn Steve for when the service is down, so there is never a broken image.
const STEVE = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">${[
  px('#b58d6d', 0, 0, 8, 8), px('#2b1e0d', 0, 0, 8, 2), px('#2b1e0d', 0, 2), px('#2b1e0d', 7, 2),
  px('#fff', 1, 4), px('#523d89', 2, 4), px('#523d89', 5, 4), px('#fff', 6, 4),
  px('#6a4030', 3, 5, 2), px('#41210c', 2, 6, 4), px('#41210c', 2, 7, 4),
].join('')}</svg>`)}`

export function PlayerHead({ name }: { name: string }) {
  const [failed, setFailed] = useState(false)
  return <img src={failed ? STEVE : `https://mc-heads.net/avatar/${encodeURIComponent(name)}/32`} onError={() => setFailed(true)}
    alt="" width={24} height={24} loading="lazy" referrerPolicy="no-referrer" className="size-6 shrink-0 rounded-sm [image-rendering:pixelated]" />
}
