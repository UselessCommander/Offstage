import { slideUrl } from './deck'
import { usePresentation } from './present'
import { SlideFrame } from './SlideFrame'

export function Audience() {
  const { view, deck } = usePresentation()
  if (!view || !deck) return null
  const slide = deck.slides[view.index]
  // Naboerne holdes klar, så skiftet sker med det samme.
  const near = deck.slides.slice(Math.max(0, view.index - 1), view.index + 2)

  return (
    <main className="audience">
      {near.map((s) => (
        <SlideFrame key={s.id} url={slideUrl(deck, s)} title="Slide" hidden={s.id !== slide.id || view.black} />
      ))}
      {view.notes && !view.dual && <aside className="audience-notes">{slide.notes || 'Ingen noter til dette slide'}</aside>}
    </main>
  )
}
