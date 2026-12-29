import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { formatTime, slideUrl } from './deck'
import { Mirror } from './Mirror'
import { act, closePrototype, stop, usePresentation } from './present'
import { prototypesOf } from './prototype'
import { SlideFrame } from './SlideFrame'

const SIZES = [18, 22, 26, 32, 38, 46]

function savedSize() {
  const size = Number(localStorage.getItem('noteSize'))
  return SIZES.includes(size) ? size : 26
}

export function Presenter() {
  const { view, deck, received, prototype, openPrototype } = usePresentation()
  const [size, setSize] = useState(savedSize)
  const [error, setError] = useState('')
  const [, tick] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => localStorage.setItem('noteSize', String(size)), [size])

  if (!view || !deck) return null
  const slide = deck.slides[view.index]
  const next = deck.slides[view.index + 1]
  const prototypes = prototypesOf(slide)
  const go = (to: string) => invoke('prototype_go', { to }).catch((e) => setError(String(e)))
  const elapsed = view.elapsed + (view.running ? performance.now() - received : 0)
  const step = (by: number) => setSize(SIZES[SIZES.indexOf(size) + by] ?? size)
  const swap = () => invoke('present_swap').then(() => setError(''), (e) => setError(String(e)))

  return (
    // Knapper må ikke beholde fokus, for så ville mellemrum trykke på dem igen.
    <main className="presenter" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
      <header>
        <strong className="timer">{formatTime(elapsed)}</strong>
        <button onClick={() => act('pause')}>{view.running ? 'Pause' : 'Fortsæt'}</button>
        <button onClick={() => act('reset')}>Nulstil</button>
        <span className="spacer" />
        <span className="clock">{new Date().toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}</span>
        <button onClick={swap} disabled={!view.connected}>Byt skærme</button>
        <button className="stop" onClick={stop}>Stop</button>
      </header>
      {!view.connected && (
        <p className="alert" role="alert">Den eksterne skærm er væk. Præsentationen fortsætter, når den er tilsluttet igen.</p>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="now">
        <div className="stage">
          <SlideFrame key={slide.id} url={slideUrl(deck, slide)} title="Nuværende slide" />
          {prototype && <Mirror status={prototype} prototype={prototypes[prototype.index]} />}
          {view.black && !prototype && <p className="blacked">Skærmen er sort. Tryk B for at vise slidet igen.</p>}
        </div>
        <nav>
          <button onClick={() => act('previous')} disabled={view.index === 0}>Forrige</button>
          <span>{view.index + 1} af {view.count}</span>
          <button onClick={() => act('next')} disabled={view.index === view.count - 1 && !view.black}>Næste</button>
          <span className="spacer" />
          {prototype ? (
            <>
              {prototype.state === 'live' && <button onClick={() => go('back')}>Tilbage</button>}
              {prototype.state === 'live' && <button onClick={() => go('reload')}>Start forfra</button>}
              <button className="strong" onClick={() => void closePrototype()}>Luk prototype (Esc)</button>
            </>
          ) : prototypes.map((_, i) => (
            <button key={i} className="strong" disabled={!view.connected} onClick={() => openPrototype(i)}>{prototypes.length > 1 ? `Åbn prototype ${i + 1}` : 'Åbn prototype (P)'}</button>
          ))}
          <button aria-pressed={view.black} onClick={() => act('black')}>Sort skærm</button>
        </nav>
      </section>
      <section className="side">
        <h2>Næste</h2>
        <div className="stage">
          {next ? <SlideFrame key={next.id} url={slideUrl(deck, next, true)} title="Næste slide" still /> : <p className="end">Sidste slide</p>}
        </div>
        <div className="notes-head">
          <h2>Noter</h2>
          <button onClick={() => step(-1)} disabled={size === SIZES[0]} aria-label="Mindre tekst">A−</button>
          <button onClick={() => step(1)} disabled={size === SIZES.at(-1)} aria-label="Større tekst">A+</button>
        </div>
        <div className="notes-text" key={slide.id} style={{ fontSize: size }}>
          {slide.notes || <span className="muted">Ingen noter til dette slide</span>}
        </div>
      </section>
    </main>
  )
}
