/** Øvelserne ligger kun på computeren og ikke i præsentationen, så de ikke følger med, når den bliver delt. */
import type { Deck } from './deck'

/** Millisekunder på hvert slide. Et slide, der ikke blev vist, er ikke med. */
export type Run = { at: number; total: number; done: boolean; times: Record<string, number> }
/** Det, præsentationen melder, når en øvelse er slut. */
export type Rehearsed = { spent: number[]; total: number; minutes: number | null }

const KEY = 'rehearsals'
const MOST = 60

const all = (): Run[] => {
  try {
    const runs = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(runs) ? runs.filter((r) => r && typeof r.times === 'object' && Number.isFinite(r.total)) : []
  } catch { return [] }
}
const store = (runs: Run[]) => { try { localStorage.setItem(KEY, JSON.stringify(runs.slice(-MOST))) } catch { /* gælder så kun nu */ } }

/** Hører øvelsen til præsentationen? Der kan være lavet lidt om, siden den blev øvet. */
const belongs = (run: Run, ids: Set<string>) => {
  const seen = Object.keys(run.times)
  return seen.length > 0 && seen.filter((id) => ids.has(id)).length / seen.length >= 0.6
}
const idsOf = (deck: Deck) => new Set(deck.slides.map((s) => s.id))

/** De ældste først. */
export const runsOf = (deck: Deck) => { const ids = idsOf(deck); return all().filter((r) => belongs(r, ids)) }

/** Den, der skal sammenlignes med: helst den seneste, der blev gjort færdig. */
export const latest = (runs: Run[]): Run | undefined => runs.filter((r) => r.done).at(-1) ?? runs.at(-1)

/** slides er slidene, som de var, da øvelsen begyndte. Det er kun en øvelse, hvis den varede lidt. */
export function keepRun(result: Rehearsed, slides: { id: string; hidden?: boolean }[]): Run | null {
  if (result.total < 5000) return null
  const last = slides.filter((s) => !s.hidden).at(-1)?.id ?? ''
  const times = Object.fromEntries(result.spent.flatMap((ms, i) => (ms > 0 && slides[i] ? [[slides[i].id, Math.round(ms)]] : [])))
  const run = { at: Date.now(), total: Math.round(result.total), done: last in times, times }
  store([...all(), run])
  return run
}

export function forgetRuns(deck: Deck) {
  const ids = idsOf(deck)
  store(all().filter((r) => !belongs(r, ids)))
}
