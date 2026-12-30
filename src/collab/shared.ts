import * as Y from 'yjs'
import type { Code, Footer, Margin, Own, Comment, Deck, Slide, Source } from '../deck'
import { parse, patch, patchText, render } from './html'

/** Hvor en ændring kommer fra. Kun dine egne kan fortrydes. */
export const LOCAL = 'local'
export const CANVAS = 'canvas'
export const REMOTE = 'remote'
const SYSTEM = 'system'

type Slides = Y.Map<Y.Map<unknown>>
const validId = (id: string) => /^[a-zA-Z0-9-]{1,64}$/.test(id)
const slidesOf = (doc: Y.Doc) => doc.getMap('slides') as Slides
const htmlOf = (doc: Y.Doc, id: string) => slidesOf(doc).get(id)?.get('html') as Y.XmlFragment | undefined

/** Hver kommentar ligger for sig, så to personer kan skrive på samme tid. */
function commentsOf(slide: Y.Map<unknown>): { comments?: Comment[] } {
  const found: Comment[] = []
  ;(slide.get('comments') as Y.Map<string> | undefined)?.forEach((value) => {
    try {
      const c = JSON.parse(value) as Comment
      if (typeof c.id !== 'string' || typeof c.text !== 'string') return
      found.push({ id: c.id, ...(typeof c.to === 'string' && { to: c.to }), author: String(c.author ?? ''), text: c.text, at: Number(c.at) || 0, ...(c.done === true && { done: true }) })
    } catch { /* Ødelagte kommentarer vises ikke. */ }
  })
  return found.length ? { comments: found.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)) } : {}
}

/** Koden er tekst, så to personer kan skrive i den samtidig. */
function codesOf(slide: Y.Map<unknown>): { codes?: Record<string, Code> } {
  const found: Record<string, Code> = {}
  const shared = slide.get('codes') as Y.Map<Y.Map<unknown>> | undefined
  for (const id of [...(shared?.keys() ?? [])].sort()) {
    const c = shared!.get(id)!
    const start = c.get('start')
    if (validId(id)) found[id] = { html: String(c.get('html') ?? ''), css: String(c.get('css') ?? ''), js: String(c.get('js') ?? ''), ...(typeof start === 'string' && start && { start }) }
  }
  return Object.keys(found).length ? { codes: found } : {}
}
function writeCodes(slide: Y.Map<unknown>, next: Record<string, Code>) {
  if (!slide.has('codes')) {
    if (!Object.keys(next).length) return
    slide.set('codes', new Y.Map())
  }
  const shared = slide.get('codes') as Y.Map<Y.Map<unknown>>
  for (const id of [...shared.keys()]) if (!next[id]) shared.delete(id)
  for (const [id, code] of Object.entries(next)) {
    if (!shared.has(id)) shared.set(id, new Y.Map<unknown>([['html', new Y.Text(code.html)], ['css', new Y.Text(code.css)], ['js', new Y.Text(code.js)]]))
    const c = shared.get(id)!
    for (const part of ['html', 'css', 'js'] as const) {
      const text = c.get(part) as Y.Text
      if (text.toString() !== code[part]) patchText(text, code[part])
    }
    if ((c.get('start') ?? '') !== (code.start ?? '')) c.set('start', code.start ?? '')
  }
}

/** Præsentationen som et fælles dokument, hvor samtidige ændringer flettes. */
export class SharedDeck {
  readonly doc = new Y.Doc()
  readonly undo: Y.UndoManager
  private rendered = new Map<string, string>()
  private gesture = ''

  constructor(state?: Uint8Array | null) {
    if (state?.length) Y.applyUpdate(this.doc, state, SYSTEM)
    this.undo = new Y.UndoManager([this.doc.getMap('meta'), this.doc.getMap('sources'), slidesOf(this.doc)], {
      trackedOrigins: new Set([LOCAL, CANVAS]),
      captureTimeout: 500,
    })
    slidesOf(this.doc).observeDeep((events) => {
      for (const event of events) {
        const id = event.path[0]
        if (typeof id === 'string') this.rendered.delete(id)
        else for (const key of (event as Y.YMapEvent<unknown>).keysChanged ?? []) this.rendered.delete(key)
      }
    })
  }

  get id() {
    return this.doc.getMap('meta').get('id') as string | undefined
  }
  get empty() {
    return slidesOf(this.doc).size === 0
  }
  state = () => Y.encodeStateAsUpdate(this.doc)
  apply = (update: Uint8Array) => Y.applyUpdate(this.doc, update, REMOTE)

  html(id: string) {
    let html = this.rendered.get(id)
    if (html === undefined) {
      const fragment = htmlOf(this.doc, id)
      html = fragment ? render(fragment) : ''
      this.rendered.set(id, html)
    }
    return html
  }

  deck(version: number): Deck {
    const sources: Record<string, Source> = {}
    this.doc.getMap('sources').forEach((value, id) => {
      const s = value as Y.Map<string>
      const text = (key: string) => String(s.get(key) ?? '')
      if (validId(id)) sources[id] = { htmlAttrs: text('htmlAttrs'), bodyAttrs: text('bodyAttrs'), head: text('head'), scripts: text('scripts'), ...(s.get('page') && { page: text('page') }) }
    })
    const slides: Slide[] = []
    for (const id of this.order()) {
      const s = slidesOf(this.doc).get(id)!
      const source = String(s.get('source') ?? '')
      if (!validId(id) || !sources[source]) continue
      slides.push({
        id,
        source,
        notes: String(s.get('notes') ?? ''),
        before: String(s.get('before') ?? ''),
        after: String(s.get('after') ?? ''),
        html: this.html(id),
        ...(Number(s.get('width')) > 0 && { width: Number(s.get('width')) }),
        ...(s.get('scroll') === true && { scroll: true }),
        ...(s.get('hidden') === true && { hidden: true }),
        ...(s.get('bare') === true && { bare: true }),
        ...(typeof s.get('transition') === 'string' && { transition: String(s.get('transition')) }),
        ...(typeof s.get('own') === 'string' && { own: JSON.parse(String(s.get('own'))) as Own }),
        ...commentsOf(s),
        ...codesOf(s),
      })
    }
    const minutes = Number(this.doc.getMap('meta').get('minutes'))
    const margin = this.doc.getMap('meta').get('margin')
    const footer = this.doc.getMap('meta').get('footer')
    return { version, title: String(this.doc.getMap('meta').get('title') ?? ''), sources, slides, ...(minutes > 0 && { minutes }), ...(typeof margin === 'string' && margin && { margin: JSON.parse(margin) as Margin }), ...(typeof footer === 'string' && footer && { footer: JSON.parse(footer) as Footer }) }
  }

  private position = (id: string) => Number(slidesOf(this.doc).get(id)?.get('order')) || 0
  private order = () => [...slidesOf(this.doc).keys()].sort((a, b) => this.position(a) - this.position(b) || (a < b ? -1 : 1))

  /** Skriver forskellen mellem det fælles dokument og `next`. */
  commit(next: Deck, undoable = true) {
    this.gesture = ''
    this.undo.captureTimeout = 500
    this.doc.transact(() => {
      const meta = this.doc.getMap('meta')
      if (!meta.has('id')) meta.set('id', crypto.randomUUID())
      if (meta.get('title') !== next.title) meta.set('title', next.title)

      if ((meta.get('minutes') ?? 0) !== (next.minutes ?? 0)) meta.set('minutes', next.minutes ?? 0)
      const margin = next.margin ? JSON.stringify(next.margin) : ''
      if ((meta.get('margin') ?? '') !== margin) meta.set('margin', margin)
      const footer = next.footer ? JSON.stringify(next.footer) : ''
      if ((meta.get('footer') ?? '') !== footer) meta.set('footer', footer)

      const sources = this.doc.getMap('sources') as Y.Map<Y.Map<string>>
      for (const [id, source] of Object.entries(next.sources)) {
        if (!sources.has(id)) sources.set(id, new Y.Map<string>())
        const shared = sources.get(id)!
        for (const [key, value] of Object.entries(source)) if (shared.get(key) !== value) shared.set(key, value)
      }

      const slides = slidesOf(this.doc)
      const keep = new Set(next.slides.map((s) => s.id))
      for (const id of [...slides.keys()]) if (!keep.has(id)) slides.delete(id)
      for (const slide of next.slides) {
        if (!slides.has(slide.id)) {
          slides.set(slide.id, new Y.Map<unknown>([['html', new Y.XmlFragment()], ['notes', new Y.Text()]]))
        }
        const shared = slides.get(slide.id)!
        for (const key of ['source', 'before', 'after', 'width', 'scroll', 'hidden', 'bare', 'transition'] as const) if (shared.get(key) !== slide[key]) shared.set(key, slide[key])
        const own = slide.own && JSON.stringify(slide.own)
        if (shared.get('own') !== own) shared.set('own', own)
        if (slide.comments?.length || shared.has('comments')) {
          if (!shared.has('comments')) shared.set('comments', new Y.Map<string>())
          const comments = shared.get('comments') as Y.Map<string>
          const wanted = new Map((slide.comments ?? []).map((c) => [c.id, JSON.stringify(c)]))
          for (const id of [...comments.keys()]) if (!wanted.has(id)) comments.delete(id)
          for (const [id, value] of wanted) if (comments.get(id) !== value) comments.set(id, value)
        }
        writeCodes(shared, slide.codes ?? {})
        const notes = shared.get('notes') as Y.Text
        if (notes.toString() !== slide.notes) patchText(notes, slide.notes)
        if (this.html(slide.id) !== slide.html) patch(shared.get('html') as Y.XmlFragment, parse(slide.html))
      }
      this.reorder(next.slides.map((s) => s.id))
    }, undoable ? LOCAL : SYSTEM)
  }

  /** Giver kun de flyttede slides en ny plads, så to personer kan flytte hver sit. */
  private reorder(ids: string[]) {
    const has = (id: string) => slidesOf(this.doc).get(id)!.has('order')
    // Længste rækkefølge, der allerede passer.
    const best: number[] = []
    const from: number[] = []
    ids.forEach((id, i) => {
      best[i] = has(id) ? 1 : 0
      from[i] = -1
      if (has(id)) for (let j = 0; j < i; j++) {
        if (best[j] && this.position(ids[j]) < this.position(id) && best[j] + 1 > best[i]) {
          best[i] = best[j] + 1
          from[i] = j
        }
      }
    })
    const fixed = new Set<number>()
    for (let i = best.indexOf(Math.max(0, ...best)); i >= 0 && best[i]; i = from[i]) fixed.add(i)
    let previous: number | null = null
    ids.forEach((id, i) => {
      if (!fixed.has(i)) {
        const next = ids.findIndex((_, j) => j > i && fixed.has(j))
        const after = next < 0 ? null : this.position(ids[next])
        // Antallet af nye i træk afgør afstanden, og lidt tilfældighed skiller samtidige flytninger ad.
        const count = (next < 0 ? ids.length : next) - i
        const step = after === null ? 1 : (after - (previous ?? after - count - 1)) / (count + 1)
        const base: number = previous ?? (after === null ? 0 : after - count - 1)
        slidesOf(this.doc).get(id)!.set('order', base + step * (0.9 + Math.random() * 0.2))
      }
      previous = this.position(id)
    })
  }

  /** Alt i ét træk med musen bliver ét fortryd-trin. */
  startGesture(key: string) {
    if (key && key === this.gesture) this.undo.captureTimeout = Number.MAX_SAFE_INTEGER
    else {
      if (key) this.undo.stopCapturing()
      this.undo.captureTimeout = 500
    }
    this.gesture = key
  }
}

/**
 * Forbindelsen til lærredet, som altid er en anelse bagud. `shadow` er præcis det, lærredet har vist,
 * så forskellen måles mod det. Ellers ville en gammel kopi overskrive andres nye ændringer.
 */
export class CanvasLink {
  private shadow = new Y.Doc({ gc: false })
  private vector: Uint8Array
  private waiting: { rev: number; update: Uint8Array }[] = []
  private rev = 0
  private seen = 0

  constructor(private deck: SharedDeck, private slide: string) {
    Y.applyUpdate(this.shadow, deck.state())
    this.vector = Y.encodeStateVector(this.shadow)
  }

  load() {
    this.rev++
    this.waiting.push({ rev: this.rev, update: Y.encodeStateAsUpdate(this.deck.doc, this.vector) })
    this.vector = Y.encodeStateVector(this.deck.doc)
    return { html: this.deck.html(this.slide), rev: this.rev, seen: this.seen }
  }

  loaded(rev: number) {
    while (this.waiting.length && this.waiting[0].rev <= rev) Y.applyUpdate(this.shadow, this.waiting.shift()!.update)
  }

  /** Giver true, når lærredet mangler noget og skal have en ny udgave. */
  change(html: string, rev: number, seq: number, gesture: string) {
    this.loaded(rev)
    this.seen = seq
    const fragment = htmlOf(this.shadow, this.slide)
    if (fragment && htmlOf(this.deck.doc, this.slide)) {
      const before = Y.encodeStateVector(this.shadow)
      this.shadow.transact(() => patch(fragment, parse(html)))
      this.deck.startGesture(gesture)
      Y.applyUpdate(this.deck.doc, Y.encodeStateAsUpdate(this.shadow, before), CANVAS)
    }
    return rev < this.rev
  }
}
