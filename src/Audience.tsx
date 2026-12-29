import { useEffect, useRef, useState } from 'react'
import { slideUrl, tellSlide } from './deck'
import { usePresentation } from './present'
import { hostOf, type Prototype, type PrototypeStatus, prototypesOf } from './prototype'
import { SlideFrame } from './SlideFrame'

export function Audience() {
  const { view, deck, prototype } = usePresentation()
  if (!view || !deck) return null
  const slide = deck.slides[view.index]
  // Naboerne holdes klar, så skiftet sker med det samme.
  const near = deck.slides.slice(Math.max(0, view.index - 1), view.index + 2)

  return (
    <main className="audience">
      {near.map((s) => (
        <SlideFrame key={s.id} url={slideUrl(deck, s)} title="Slide" hidden={s.id !== slide.id || view.black} />
      ))}
      <Growing slide={slide.id} status={prototype} prototypes={prototypesOf(slide)} />
      {view.notes && !view.dual && <aside className="audience-notes">{slide.notes || 'Ingen noter til dette slide'}</aside>}
    </main>
  )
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
