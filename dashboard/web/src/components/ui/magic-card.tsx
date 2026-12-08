import React from "react"

import { cn } from "@/lib/utils"

// Magic Card, reworked like the old dashboard: one pointer listener for the whole page gives every card
// the pointer position in its own coordinates, so the glow on the border spills over to neighbouring cards.
const cards = new Set<HTMLElement>()
let listening = false
function track(e: PointerEvent) {
  for (const el of cards) {
    const r = el.getBoundingClientRect()
    el.style.setProperty("--mx", `${e.clientX - r.left}px`)
    el.style.setProperty("--my", `${e.clientY - r.top}px`)
  }
}

interface MagicCardProps {
  children?: React.ReactNode
  className?: string
  gradientSize?: number
  gradientColor?: string
  gradientFrom?: string
  gradientTo?: string
}

export function MagicCard({
  children,
  className,
  gradientSize = 260,
  gradientColor = "#262626",
  gradientFrom = "#9E7AFF",
  gradientTo = "#FE8BBB",
}: MagicCardProps) {
  const ref = React.useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    cards.add(el)
    if (!listening && !document.documentElement.classList.contains("calm")) { listening = true; addEventListener("pointermove", track, { passive: true }) }
    return () => { cards.delete(el) }
  }, [])

  return (
    <div
      ref={ref}
      className={cn("group relative isolate overflow-hidden rounded-[inherit] [--mx:-999px] [--my:-999px]", className)}
      style={{ "--size": `${gradientSize}px`, "--from": gradientFrom, "--to": gradientTo, "--spot": gradientColor } as React.CSSProperties}
    >
      {/* Glass face. */}
      <div className="bg-card absolute inset-0 -z-10 rounded-[inherit]" />
      {/* Border: plain line plus the pointer glow; the mask keeps only the 1px ring. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] p-px [mask:linear-gradient(#000_0_0)_content-box_exclude,linear-gradient(#000_0_0)] [background:radial-gradient(var(--size)_circle_at_var(--mx)_var(--my),var(--from),var(--to)_45%,transparent_70%),var(--color-border)]"
      />
      {/* Inside lights up only on the hovered card. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-px z-30 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover:opacity-100 calm:hidden [background:radial-gradient(var(--size)_circle_at_var(--mx)_var(--my),var(--spot),transparent_70%)]"
      />
      <div className="relative z-40">{children}</div>
    </div>
  )
}
