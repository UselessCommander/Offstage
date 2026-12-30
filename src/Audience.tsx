import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Deck, stepUrl, tellSlide } from './deck'
import { Overview } from './Overview'
import { Pointer, zoomStyle } from './Pointer'
import { type PresentView, usePresentation } from './present'
import { hostOf, type Prototype, type PrototypeStatus, prototypesOf } from './prototype'
import { SlideFrame } from './SlideFrame'

export function Audience() {
  const { view, deck, prototype, overview, zooming, go } = usePresentation()
  if (!view || !deck) return null
  const slide = deck.slides[view.index]

  return (
    <main className="audience">
      <div className="zoom" style={zoomStyle(view.zoom, { width: innerWidth, height: innerHeight })}>
        <Slides deck={deck} view={view} />
      </div>
      <Growing slide={slide.id} status={prototype} prototypes={prototypesOf(slide)} />
      {!prototype && !view.black && <Pointer laser={view.laser} zooming={zooming} zoom={view.zoom} />}
      {view.notes && !view.dual && <aside className="audience-notes">{slide.notes || 'Ingen noter til dette slide'}</aside>}
      {overview && <Overview deck={deck} index={view.index} onGo={go} />}
    </main>
  )
}

/** Hvor længe det gamle slide bliver liggende under det nye. */
const LEAVING: Record<string, number> = { fade: 520, push: 620, morph: 200 }

/** Slidet og dets naboer. Det gamle bliver stående, til det nye er indlæst, så der aldrig blinker en tom side. */
function Slides({ deck, view }: { deck: Deck; view: PresentView }) {
  const wanted = deck.slides[view.index]
  const [shown, setShown] = useState(wanted.id)
  const [leaving, setLeaving] = useState<{ id: string; kind: string } | null>(null)
  const ready = useRef(new Set<string>())
  const [, loaded] = useState(0)
  const isReady = ready.current.has(wanted.id)

  useLayoutEffect(() => {
    if (shown === wanted.id) return
    let stopped = false
    const swap = () => {
      if (stopped) return
      stopped = true
      const kind = view.forward && !view.black ? wanted.transition ?? '' : ''
      setLeaving(LEAVING[kind] ? { id: shown, kind } : null)
      setShown(wanted.id)
    }
    if (!isReady) {
      const timer = setTimeout(swap, 1500)
      return () => { stopped = true; clearTimeout(timer) }
    }
    if (!view.forward || wanted.transition !== 'morph') return swap()
    // Spørg det gamle slide, hvor tingene står, og lad det nye begynde derfra.
    const receive = (e: MessageEvent) => {
      if (e.data?.offstage !== 'pieces' || stopped) return
      swap()
      // Efter 'show', som starter slidens egne animationer.
      requestAnimationFrame(() => tellSlide(wanted.id, { offstage: 'morph', from: e.data.pieces }))
    }
    addEventListener('message', receive)
    tellSlide(shown, { offstage: 'pieces' })
    const timer = setTimeout(swap, 250)
    return () => {
      stopped = true
      removeEventListener('message', receive)
      clearTimeout(timer)
    }
  }, [shown, wanted, isReady, view.forward, view.black])

  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(null), LEAVING[leaving.kind])
    return () => clearTimeout(timer)
  }, [leaving])

  const keep = new Set([shown, wanted.id, leaving?.id, deck.slides[view.next ?? -1]?.id, deck.slides[view.previous ?? -1]?.id])
  const near = deck.slides.filter((s) => keep.has(s.id))
  for (const id of ready.current) if (!keep.has(id)) ready.current.delete(id)
  return near.map((s) => (
    <div
      key={s.id}
      className="layer"
      data-now={s.id === shown}
      data-enter={leaving && s.id === shown ? leaving.kind : undefined}
      data-leave={s.id === leaving?.id ? leaving.kind : undefined}
    >
      <SlideFrame
        url={stepUrl(deck, s)}
        title="Slide"
        hidden={(s.id !== shown && s.id !== leaving?.id) || view.black}
        current={s.id === shown || s.id === leaving?.id}
        step={s.id === wanted.id ? view.step : s.id === shown || s.id === leaving?.id ? undefined : 0}
        onReady={() => { ready.current.add(s.id); loaded((n) => n + 1) }}
      />
    </div>
  ))
}

type Rect = [number, number, number, number]

/** Billedet af prototypen vokser fra sin plads på slidet, til det rigtige vindue er klar oven på. */
function Growing({ slide, status, prototypes }: { slide: string; status: PrototypeStatus | null; prototypes: Prototype[] }) {
  const [shown, setShown] = useState<{ prototype: Prototype; from: Rect; to: Rect; slide: string } | null>(null)
  const [large, setLarge] = useState(false)
  const list = useRef(prototypes)
  list.current = prototypes
  const index = status?.index ?? -1
  const target = status?.rect?.join()

  useEffect(() => {
    if (!target) {
      setLarge(false)
      const timer = setTimeout(() => setShown(null), 380)
      return () => clearTimeout(timer)
    }
    const prototype = list.current[index]
    if (!prototype) return
    const to = target.split(',').map(Number) as Rect
    let done = false
    const begin = (from: Rect) => {
      if (done) return
      done = true
      setShown({ prototype, from, to, slide })
      // Først på plads over slidet, så ud i fuld størrelse.
      requestAnimationFrame(() => requestAnimationFrame(() => setLarge(true)))
    }
    const receive = (e: MessageEvent) => {
      const rect = e.data?.offstage === 'prototype-at' && e.data.rect
      if (Array.isArray(rect) && rect.length === 4 && rect.every(Number.isFinite)) begin(rect as Rect)
    }
    addEventListener('message', receive)
    tellSlide(slide, { offstage: 'prototype-where', index })
    const timer = setTimeout(() => begin(to), 120)
    return () => {
      removeEventListener('message', receive)
      clearTimeout(timer)
    }
  }, [target, index, slide])

  if (!shown || shown.slide !== slide) return null
  const { prototype, from, to } = shown
  const [x, y, w, h] = large ? to : from
  return (
    <div className="growing" data-large={large}>
      <div data-phone={prototype.width < prototype.height} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
        {prototype.image ? <img src={prototype.image} alt="" /> : <span>{hostOf(prototype.url)}</span>}
      </div>
    </div>
  )
}
