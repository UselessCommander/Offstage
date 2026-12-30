import type { Deck } from '../deck'
import { heightFor, slideUrl } from '../deck'

export type Decision = {
  deck: boolean
  selector: string
  count: number
  size: { width: number; height: number } | null
  left: string[]
  tall: number[]
}
export type Block = { label: string; extra: '' | 'menu' | 'footer'; heading: boolean; large: boolean; title: boolean }
export type Measure = { page: number; blocks: { top: number; bottom: number; height: number; padding: number }[] }
export type Group = { from: number; to: number; skip: boolean }
export type Part = { before: string; after: string; html: string }
export type Captured = { html: string; styles: string[]; text: number }

/** Bredder, en side kan vises i. Den mindste, hvor alt kan ses, giver den største tekst. */
export const WIDTHS = [1280, 1440, 1600, 1760, 1920, 2240, 2560, 3000, 3600, 4400, 5400, 6600, 8000, 10000, 12000, 14000, 16000]
const heightOf = heightFor

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Taler med siden i den isolerede iframe. Svarene er fremmed indhold og ender kun på slides. */
export class PageFrame {
  constructor(private frame: HTMLIFrameElement) {}

  resize(width: number) {
    this.frame.style.width = `${width}px`
    this.frame.style.height = `${heightOf(width)}px`
  }

  private receive<T>(match: (data: Record<string, unknown>) => boolean, seconds: number, start: () => void): Promise<T> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        removeEventListener('message', listener)
      }
      const listener = (e: MessageEvent) => {
        if (e.source !== this.frame.contentWindow || !e.data || !match(e.data)) return
        done()
        resolve(e.data as T)
      }
      const timer = setTimeout(() => {
        done()
        reject('Siden svarede ikke. Prøv at importere den igen.')
      }, seconds * 1000)
      addEventListener('message', listener)
      start()
    })
  }

  /** Lader sidens egne scripts køre og giver resultatet. */
  capture(deck: Deck): Promise<Captured> {
    this.resize(1440)
    return this.receive<Captured>((m) => m.offstage === 'captured' && typeof m.html === 'string' && Array.isArray(m.styles), 14, () => {
      this.frame.src = `${slideUrl(deck, deck.slides[0])}&capture&t=${Date.now()}`
    })
  }

  /** Bladrer oplægget igennem med dets egen kode for at se, hvordan det virker. */
  explore(deck: Deck): Promise<{ key: string; slides: Record<string, unknown>[] }> {
    this.resize(1920)
    return this.receive((m) => m.offstage === 'explored' && typeof m.key === 'string' && Array.isArray(m.slides), 75, () => {
      this.frame.src = `${slideUrl(deck, deck.slides[0])}&probe&t=${Date.now()}`
    })
  }

  inspect(deck: Deck) {
    this.resize(1920)
    return this.receive((m) => m.offstage === 'inspect' && m.type === 'ready', 15, () => {
      this.frame.src = `${slideUrl(deck, deck.slides[0])}&inspect&t=${Date.now()}`
    })
  }

  ask<T>(type: string, data: Record<string, unknown> = {}, width?: number): Promise<T> {
    if (width) this.resize(width)
    return this.receive<T>((m) => m.offstage === 'inspect' && m.type === type, 10, () => this.tell(type, { ...data, width }))
  }

  tell(type: string, data: Record<string, unknown> = {}) {
    this.frame.contentWindow?.postMessage({ offstage: 'inspect', type, ...data }, '*')
  }

  /** Måler siden i flere bredder, til det hele kan være på ét slide. */
  async measureAll(): Promise<Map<number, Measure>> {
    const all = new Map<number, Measure>()
    for (const width of WIDTHS) {
      const m = await this.ask<Measure>('measure', {}, width)
      all.set(width, m)
      if (m.page <= heightOf(width) + 2 && m.blocks.every((b) => b.height + b.padding <= heightOf(width) + 2)) break
    }
    await wait(0)
    return all
  }
}

const groupHeight = (m: Measure, from: number, to: number) => {
  let height = m.blocks[from].padding
  for (let i = from; i <= to; i++) height += m.blocks[i].height + (i > from ? Math.max(0, m.blocks[i].top - m.blocks[i - 1].bottom) : 0)
  return height
}

/** Den mindste bredde, hvor blokkene kan være på ét slide. */
export function widthFor(all: Map<number, Measure>, from: number, to: number) {
  for (const [width, m] of all) if (groupHeight(m, from, to) <= heightOf(width) + 2) return width
  return [...all.keys()].at(-1)!
}
export function widthForPage(all: Map<number, Measure>) {
  for (const [width, m] of all) if (m.page <= heightOf(width) + 2) return width
  return [...all.keys()].at(-1)!
}

/** Et første bud på, hvor siden skal deles. */
export function suggest(blocks: Block[], all: Map<number, Measure>): { cuts: Set<number>; skipped: Set<number> } {
  const cuts = new Set<number>()
  const skipped = new Set(blocks.flatMap((b, i) => (b.extra ? [i] : [])))
  // Er alt menu eller footer, er der ikke noget tilbage.
  if (skipped.size === blocks.length) skipped.clear()
  const m = all.get(1440) ?? [...all.values()][0]
  const room = 810
  let from = 0
  blocks.forEach((b, i) => {
    if (!i) return
    if (skipped.has(i) !== skipped.has(i - 1)) {
      from = i
      cuts.add(i)
      return
    }
    const fits = groupHeight(m, from, i) <= room * 1.1
    // En overskrift eller en smal stribe skal ikke stå alene på et slide.
    const small = (blocks.slice(from, i).every((x) => !x.large) && groupHeight(m, from, i - 1) < 180) || blocks.slice(from, i).every((x) => x.title)
    if (small && (fits || blocks[i - 1].title)) return
    if (b.heading || b.large || !fits) {
      from = i
      cuts.add(i)
    }
  })
  return { cuts, skipped }
}

export function groupsOf(count: number, cuts: Set<number>, skipped: Set<number>): Group[] {
  const groups: Group[] = []
  for (let i = 0; i < count; i++) {
    const last = groups.at(-1)
    const skip = skipped.has(i)
    if (last && last.skip === skip && !cuts.has(i)) last.to = i
    else groups.push({ from: i, to: i, skip })
  }
  return groups
}
