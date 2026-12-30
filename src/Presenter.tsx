import { invoke } from '@tauri-apps/api/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTime, slideUrl, stepUrl } from './deck'
import { Mirror } from './Mirror'
import { Dialog } from './Dialog'
import { PhoneRemote } from './PhoneRemote'
import { Overview } from './Overview'
import { Pointer, zoomStyle } from './Pointer'
import { act, closePrototype, stop, usePresentation } from './present'
import { prototypesOf } from './prototype'
import { Icon, Tool } from './ui/Icon'
import { SlideFrame } from './SlideFrame'
import { latest, runsOf } from './rehearsal'

const SIZES = [18, 22, 26, 32, 38, 46]

function savedSize() {
  const size = Number(localStorage.getItem('noteSize'))
  return SIZES.includes(size) ? size : 26
}

export function Presenter() {
  const { view, deck, received, prototype, openPrototype, overview, setOverview, zooming, setZooming, go: goTo } = usePresentation()
  const [size, setSize] = useState(savedSize)
  const [error, setError] = useState('')
  const [, tick] = useState(0)
  const [phone, setPhone] = useState(false)
  const alone = !!view?.rehearse && !view.dual
  /** Tiderne fra sidste øvelse. */
  const last = useMemo(() => (view?.rehearse && deck ? latest(runsOf(deck))?.times : undefined), [view?.rehearse, deck])
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => localStorage.setItem('noteSize', String(size)), [size])

  if (!view || !deck) return null
  const slide = deck.slides[view.index]
  const next = view.next === null ? undefined : deck.slides[view.next]
  const prototypes = prototypesOf(slide)
  const go = (to: string) => invoke('prototype_go', { to }).catch((e) => setError(String(e)))
  const elapsed = view.elapsed + (view.running ? performance.now() - received : 0)
  const spent = view.spent + (view.running ? performance.now() - received : 0)
  const total = (view.minutes ?? 0) * 60000
  const left = total - elapsed
  // Den sidste femtedel, dog højst de sidste to minutter.
  const pace = !total ? '' : left < 0 ? 'over' : left < Math.min(120000, total / 5) ? 'soon' : 'fine'
  const step = (by: number) => setSize(SIZES[SIZES.indexOf(size) + by] ?? size)
  const swap = () => invoke('present_swap').then(() => setError(''), (e) => setError(String(e)))
  const waiting = view.steps - view.step

  return (
    // Knapper må ikke beholde fokus, for så ville mellemrum trykke på dem igen.
    <main className="presenter" onClick={(e) => { if (!(e.target as Element).closest('input')) (document.activeElement as HTMLElement | null)?.blur() }}>
      <header>
        {total ? (
          <strong className="timer" data-pace={pace} aria-label={left < 0 ? 'Over tiden' : 'Tid tilbage'}>{left < 0 ? '+' : ''}{formatTime(left < 0 ? left : left + 999)}</strong>
        ) : <strong className="timer">{formatTime(elapsed)}</strong>}
        {total > 0 && <span className="muted">{pace === 'over' ? 'over tiden' : 'tilbage'} · {formatTime(elapsed)} gået</span>}
        {view.rehearse && <span className="on-slide"><strong>{formatTime(spent)}</strong> på slidet{last?.[slide.id] ? <span className="muted"> · sidst {formatTime(last[slide.id])}</span> : null}</span>}
        <Tool icon={view.running ? 'pause' : 'play'} label={view.running ? 'Sæt uret på pause' : 'Start uret igen'} onClick={() => act('pause')} />
        <Tool icon="reset" label={view.rehearse ? 'Begynd øvelsen forfra' : 'Nulstil uret'} onClick={() => { void act('reset'); if (view.rehearse) void act('first') }} />
        <label className="minutes">
          <Icon name="timer" />
          <input type="number" aria-label="Minutter i alt" min={0} max={600} placeholder="–" value={view.minutes ?? ''} onChange={(e) => act(`minutes:${e.target.value}`)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur() }} />
          min.
        </label>
        <span className="spacer" />
        <span className="clock">{new Date().toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })}</span>
        <button onClick={() => setPhone(true)}><Icon name="phone" />Mobil</button>
        {!alone && <button onClick={swap} disabled={!view.connected}><Icon name="swap" />Byt skærme</button>}
        <button className="stop" onClick={stop}><Icon name="close" />{view.rehearse ? 'Slut øvelsen' : 'Stop'}</button>
      </header>
      {!view.connected && !alone && (
        <p className="alert" role="alert">Den eksterne skærm er væk. Præsentationen fortsætter, når den er tilsluttet igen.</p>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="now">
        <div className="stage" ref={stage}>
          <div className="zoom" style={zoomStyle(view.zoom, stage.current && stage.current.getBoundingClientRect())}>
            <SlideFrame key={slide.id} url={stepUrl(deck, slide)} title="Nuværende slide" sound={alone ? 'on' : 'off'} step={view.step} />
          </div>
          {!prototype && <Pointer laser={view.laser} zooming={zooming} zoom={view.zoom} />}
          {prototype && <Mirror status={prototype} prototype={prototypes[prototype.index]} />}
          {view.black && !prototype && <p className="blacked">Skærmen er sort. Tryk B for at vise slidet igen.</p>}
        </div>
        <nav>
          <button className="tool" aria-label="Forrige" title="Forrige" onClick={() => act('previous')} disabled={view.previous === null && view.step === 0}><Icon name="left" size={20} /></button>
          <span>{view.index + 1} af {view.count}{view.steps > 0 && <span className="muted"> · klik {view.step} af {view.steps}</span>}</span>
          <button className="light" onClick={() => act('next')} disabled={!waiting && view.next === null && !view.black}>Næste<Icon name="right" /></button>
          <span className="spacer" />
          {prototype ? (
            <>
              {prototype.state === 'live' && <button onClick={() => go('back')}><Icon name="undo" />Tilbage</button>}
              {prototype.state === 'live' && <button onClick={() => go('reload')}><Icon name="refresh" />Start forfra</button>}
              <button className="strong" onClick={() => void closePrototype()}><Icon name="close" />Luk prototype (Esc)</button>
            </>
          ) : prototypes.map((_, i) => (
            <button key={i} className="strong" disabled={!view.connected} onClick={() => openPrototype(i)}><Icon name="prototype" />{prototypes.length > 1 ? `Åbn prototype ${i + 1}` : 'Åbn prototype (P)'}</button>
          ))}
          <button aria-pressed={overview} title="Oversigt (O)" onClick={() => setOverview(!overview)}><Icon name="overview" />Oversigt</button>
          <button aria-pressed={view.laser} title="Laser (L)" onClick={() => act('laser')}><Icon name="laser" />Laser</button>
          <button aria-pressed={zooming || !!view.zoom} title="Zoom (Z)" onClick={() => { if (view.zoom) void act('zoom:'); setZooming(!(zooming || view.zoom)) }}><Icon name="zoom" />Zoom</button>
          <button aria-pressed={view.black} title="Sort skærm (B)" onClick={() => act('black')}><Icon name="black" />Sort</button>
        </nav>
        {zooming && !view.zoom && <p className="muted">Klik på det, publikum skal se tættere på. Rul for mere eller mindre, og klik igen for at zoome ud.</p>}
      </section>
      <section className="side">
        <h2>{waiting ? `Næste slide efter ${waiting} klik` : 'Næste'}</h2>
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
      {phone && <Dialog title="Mobilen som fjernbetjening" onClose={() => setPhone(false)}><PhoneRemote /></Dialog>}
      {overview && <Overview deck={deck} index={view.index} onGo={goTo} />}
    </main>
  )
}
