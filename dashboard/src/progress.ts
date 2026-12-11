// How far a starting server is: from the image pull and from what the container has logged so far.
export type Phase = 'image' | 'download' | 'mods' | 'world';
export type Progress = { phase: Phase; percent?: number };
const ORDER: Phase[] = ['image', 'download', 'mods', 'world'];

/** Sums Docker's per-layer download events. Layers show up one by one, so the number is never allowed to drop. */
export function pullTracker() {
  const layers = new Map<string, [number, number]>();
  let best = 0;
  return (e: { id?: string; status?: string; progressDetail?: { current?: number; total?: number } }) => {
    const { current, total } = e.progressDetail ?? {};
    if (e.id && e.status === 'Downloading' && total) layers.set(e.id, [current ?? 0, total]);
    let c = 0, t = 0;
    for (const [a, b] of layers.values()) { c += a; t += b; }
    if (t) best = Math.max(best, Math.min(100, Math.round((c / t) * 100)));
    return best;
  };
}

/** The furthest phase the log shows. */
export function phaseOf(log: string): Progress | undefined {
  if (/Preparing (level|start region|spawn area)|Selecting global world spawn|Done \(/.test(log)) {
    const percent = [...log.matchAll(/Preparing spawn area: (\d+)%/g)].at(-1)?.[1];
    return { phase: 'world', ...(percent ? { percent: +percent } : {}) };
  }
  if (/Loading \d+ mods|Loading server plugin|Initializing plugins/.test(log)) return { phase: 'mods' };
  // Only real download lines: the image logs its own setup steps on every start.
  if (/Download(ing|ed)|Installing|Unpacking/.test(log)) return { phase: 'download' };
}

/** Keeps the later of two readings: the log tail can scroll past the line that named the phase. */
export const further = (a?: Progress, b?: Progress) => (!b || (a && ORDER.indexOf(a.phase) > ORDER.indexOf(b.phase)) ? a : b);
