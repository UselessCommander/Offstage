import { Icon } from './ui/Icon'
import type { CanvasState } from './Canvas'
import type { Deck, Slide } from './deck'
import { effectName, loopName } from './MotionPanel'

export const MARGIN = { x: 96, y: 80, on: true }

const TRANSITIONS = [['', 'Ingen'], ['fade', 'Ton over'], ['push', 'Skub til siden'], ['morph', 'Glid fra forrige']] as const

/** Vises, når intet på slidet er valgt. */
export function SlideSettings({ deck, slide, index, state, onSlide, onDeck, onCanvas }: {
  deck: Deck
  slide: Slide
  index: number
  state: CanvasState
  onSlide: (part: Partial<Slide>) => void
  onDeck: (edit: (deck: Deck) => Deck, key?: string) => void
  onCanvas: (type: string, data?: Record<string, unknown>) => void
}) {
  const margin = deck.margin ?? { ...MARGIN, on: false }
  const setMargin = (part: Partial<typeof margin>) => onDeck((d) => ({ ...d, margin: { ...margin, ...part } }))
  const { own } = slide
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
      {own && (
        <section>
          <h2>Filens egen kode</h2>
          <label className="check">
            <input type="checkbox" checked={!own.off} onChange={(e) => onSlide({ own: { ...own, off: e.target.checked ? undefined : true } })} />
            Kør animationer og knapper fra filen
          </label>
          <p className="muted">{own.off
            ? 'Koden er slået fra på det her slide, så alt kan rettes. Animationer i filens CSS kører stadig.'
            : `${own.steps ? `Koden bruger selv ${own.steps} klik her. ` : ''}Den kører, når du afspiller og præsenterer. Bliver noget, du retter, lavet om igen, så slå den fra.`}</p>
        </section>
      )}
      <section>
        <h2>Animationer</h2>
        {state.motions.length ? (
          <>
            <ol className="motions">
              {state.motions.map((m) => (
                <li key={m.path}>
                  <button onClick={() => onCanvas('select', { path: m.path })}>
                    <b data-auto={!m.step}>{m.clicks || '▸'}</b>
                    <span>{m.name}</span>
                    <small>{m.effect === 'none' ? (m.loop ? loopName(m.loop) : 'Vises') : effectName(m.effect)}</small>
                  </button>
                </li>
              ))}
            </ol>
            <button onClick={() => onCanvas('preview', { all: true })}><Icon name="play" />Vis dem alle</button>
          </>
        ) : <p className="muted">Vælg noget på slidet, og åbn fanen Animation for at få det til at flyve ind.</p>}
      </section>
      <section id="footer-settings">
        <h2>Bund</h2>
        <label className="check">
          <input type="checkbox" checked={!!deck.footer} onChange={(e) => onDeck((d) => ({ ...d, footer: e.target.checked ? { text: '', number: true, date: false, skip: true } : undefined }))} />
          Samme bund på alle slides
        </label>
        {deck.footer && (
          <>
            <input className="name" aria-label="Tekst i bunden" placeholder="Navn, fag eller firma" maxLength={90} value={deck.footer.text} onChange={(e) => { const text = e.target.value; onDeck((d) => ({ ...d, footer: { ...d.footer!, text } }), 'footer') }} />
            {([['number', 'Slidets nummer'], ['date', 'Dagens dato'], ['skip', 'Ikke på det første slide']] as const).map(([name, label]) => (
              <label key={name} className="check">
                <input type="checkbox" checked={deck.footer![name]} onChange={(e) => { const on = e.target.checked; onDeck((d) => ({ ...d, footer: { ...d.footer!, [name]: on } })) }} />
                {label}
              </label>
            ))}
            {!(deck.footer.skip && index === 0) && (
              <label className="check">
                <input type="checkbox" checked={!!slide.bare} onChange={(e) => onSlide({ bare: e.target.checked || undefined })} />
                Skjul den på det her slide
              </label>
            )}
          </>
        )}
      </section>
      <section>
        <h2>Margen</h2>
        <label className="check">
          <input type="checkbox" checked={margin.on} onChange={(e) => setMargin({ on: e.target.checked })} />
          Hold alt inden for margenen
        </label>
        {margin.on && (
          <>
            <div className="pair">
              {([['x', 'Sider', 600], ['y', 'Top, bund', 400]] as const).map(([key, label, max]) => (
                <label key={key} className="field">
                  <span>{label}</span>
                  <input type="number" min={0} max={max} step={8} value={margin[key]} onChange={(e) => setMargin({ [key]: Math.min(max, Math.max(0, Math.round(Number(e.target.value)))) })} />
                </label>
              ))}
            </div>
            {state.outside > 0
              ? <button onClick={() => onCanvas('command', { name: 'tuck' })}><Icon name="margin" />Ryk {state.outside === 1 ? 'én ting' : `${state.outside} ting`} ind</button>
              : <p className="muted">Gælder alle slides. Hold {navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl'} nede for at trække forbi den.</p>}
          </>
        )}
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
