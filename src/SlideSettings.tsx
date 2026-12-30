import { Icon } from './ui/Icon'
import type { Deck, Slide } from './deck'

const TRANSITIONS = [['', 'Ingen'], ['fade', 'Ton over'], ['push', 'Skub til siden'], ['morph', 'Glid fra forrige']] as const

/** Vises, når intet på slidet er valgt. */
export function SlideSettings({ deck, slide, index, onSlide, onDeck }: {
  deck: Deck
  slide: Slide
  index: number
  onSlide: (part: Partial<Slide>) => void
  onDeck: (edit: (deck: Deck) => Deck) => void
}) {
  const value = slide.transition ?? ''
  const same = deck.slides.every((s) => (s.transition ?? '') === value)
  return (
    <>
      <section>
        <h2>Slide {index + 1}</h2>
        <label className="line">
          <span>Overgang</span>
          <select value={value} onChange={(e) => onSlide({ transition: e.target.value || undefined })}>
            {TRANSITIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {value === 'morph' && <p className="muted">Det, der går igen på forrige slide, glider hen til sin nye plads. Dublér et slide, og flyt rundt på tingene.</p>}
        {!same && <button onClick={() => onDeck((d) => ({ ...d, slides: d.slides.map((s) => ({ ...s, transition: slide.transition })) }))}><Icon name="slides" />Brug på alle slides</button>}
        <label className="check">
          <input type="checkbox" checked={!!slide.hidden} onChange={(e) => onSlide({ hidden: e.target.checked || undefined })} />
          Spring over, når jeg præsenterer
        </label>
      </section>
      <section>
        <h2>Præsentation</h2>
        <label className="line">
          <span>Varighed</span>
          <span className="field">
            <input type="number" min={0} max={600} placeholder="Ingen" value={deck.minutes ?? ''} onChange={(e) => {
              const minutes = Math.min(600, Math.max(0, Math.round(Number(e.target.value))))
              onDeck((d) => ({ ...d, minutes: minutes || undefined }))
            }} />
            <em>min.</em>
          </span>
        </label>
        <p className="muted">{deck.minutes ? 'Uret tæller ned på din egen skærm og skifter farve til sidst.' : 'Skriv, hvor lang tid du har, så tæller uret ned.'}</p>
      </section>
    </>
  )
}
