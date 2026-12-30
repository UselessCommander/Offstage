import { useEffect } from 'react'
import { type Deck, slideUrl } from './deck'
import { LazyFrame } from './LazyFrame'

/** Alle slides på én gang, så du kan hoppe direkte til et. */
export function Overview({ deck, index, onGo }: { deck: Deck; index: number; onGo: (index: number) => void }) {
  useEffect(() => document.querySelector('.overview [aria-current=true]')?.scrollIntoView({ block: 'center' }), [])
  return (
    <div className="overview" role="dialog" aria-label="Oversigt">
      <ol>
        {deck.slides.map((s, i) => (
          <li key={s.id}>
            <button aria-current={i === index} aria-label={`Slide ${i + 1}`} data-hidden={!!s.hidden} onClick={() => onGo(i)}>
              <span className="mini"><LazyFrame url={slideUrl(deck, s, true)} title={`Slide ${i + 1}`} /></span>
              <span>{i + 1}{s.hidden && ' · Skjult'}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
