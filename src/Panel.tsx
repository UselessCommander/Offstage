import { type ReactNode, useEffect, useState } from 'react'
import type { CanvasApi, CanvasState, CodeError, Info } from './Canvas'
import { MotionPanel } from './MotionPanel'
import { Icon, Tool } from './ui/Icon'

const FONTS = ['system-ui', 'Helvetica Neue', 'Arial', 'Avenir Next', 'Futura', 'Gill Sans', 'Georgia', 'Playfair Display', 'DM Sans', 'Didot', 'Times New Roman', 'Menlo', 'Courier New']
const WEIGHTS = [[300, 'Let'], [400, 'Normal'], [500, 'Medium'], [600, 'Halvfed'], [700, 'Fed'], [800, 'Ekstra fed'], [900, 'Sort']] as const

type Props = {
  state: CanvasState
  canvas: () => CanvasApi | null
  onReplaceImage: () => void
  onPrototype: (what: 'edit' | 'picture' | 'try') => void
  codeError?: CodeError
  codeOn: boolean
  onAllowCode: () => void
  /** Feltet til et link. */
  link: ReactNode
  /** Fanen Kode for det valgte element. */
  elementCode: ReactNode
  /** Indstillinger for det valgte diagram. */
  chart: ReactNode
  /** Indstillinger for selve slidet, når intet er valgt. */
  slide: ReactNode
}

/** Udkast mens man skriver. Værdien bruges ved Enter, piletaster og når feltet forlades. */
function NumberField({ label, value, onChange, step = 1, min, max, unit }: {
  label: string; value: number; onChange: (value: number) => void; step?: number; min?: number; max?: number; unit?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (text: string) => {
    const number = Number(text.replace(',', '.'))
    setDraft(null)
    if (text.trim() === '' || Number.isNaN(number)) return
    const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number))
    if (next !== value) onChange(Math.round(next * 100) / 100)
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={draft ?? String(value).replace('.', ',')}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && commit(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value)
          else if (e.key === 'Escape') setDraft(null)
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const by = step * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)
            commit(String(Number(e.currentTarget.value.replace(',', '.')) + by))
          }
        }}
      />
      {unit && <em>{unit}</em>}
    </label>
  )
}

function ColorField({ label, value, palette, onChange, onClear }: {
  label: string; value: string; palette: string[]; onChange: (value: string) => void; onClear?: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const text = (draft ?? '').trim().replace(/^#?/, '#')
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text)) onChange(text)
    setDraft(null)
  }
  return (
    <div className="color">
      {label && <span>{label}</span>}
      <input type="color" aria-label={`${label || 'Farve'}: vælg farve`} value={value || '#ffffff'} className={value ? '' : 'none'} onChange={(e) => onChange(e.target.value)} />
      <input
        className="hex"
        aria-label={`${label}: farvekode`}
        placeholder="Ingen"
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && commit()}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {onClear && <Tool icon="close" label="Fjern farven" onClick={onClear} disabled={!value} />}
      <div className="swatches">
        {palette.map((c) => (
          <button key={c} style={{ background: c }} aria-label={`${label}: ${c}`} title={c} aria-pressed={c === value} onClick={() => onChange(c)} />
        ))}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2>{title}</h2>}
      {children}
    </section>
  )
}

export function Panel({ state, canvas, onReplaceImage, onPrototype, chart, slide, ...code }: Props) {
  const { info, palette, background } = state
  const command = (name: string) => {
    canvas()?.send('command', { name })
    canvas()?.focus()
  }
  return (
    <aside className="panel" aria-label="Egenskaber">
      {info ? (
        <Selected info={info} palette={palette} canvas={canvas} command={command} onReplaceImage={onReplaceImage} onPrototype={onPrototype} chart={chart} {...code} />
      ) : (
        <div className="design">
          {slide}
          {background && (
            <Section title="Baggrund">
              <ColorField label="Farve" value={background.image ? '' : background.color} palette={palette} onChange={(value) => canvas()?.send('background', { value })} />
            </Section>
          )}
          <p className="muted hint">Klik på noget på slidet for at ændre det. Dobbeltklik på tekst for at skrive.</p>
        </div>
      )}
    </aside>
  )
}

const VIEWS = [['look', 'Udseende', 'look'], ['place', 'Placering', 'move'], ['motion', 'Animation', 'wand'], ['code', 'Kode', 'code']] as const
let lastView: (typeof VIEWS)[number][0] = 'look'

const gradient = (s: { angle: number; from: string; to: string }) => `linear-gradient(${s.angle}deg,${s.from},${s.to})`
function Gradient({ stops, palette, style }: { stops: NonNullable<Info['stops']>; palette: string[]; style: (styles: Record<string, string>) => void }) {
  const set = (part: Partial<typeof stops>) => style({ background: gradient({ ...stops, ...part }) })
  return (
    <>
      <ColorField label="Fra" value={stops.from} palette={palette} onChange={(from) => set({ from })} />
      <ColorField label="Til" value={stops.to} palette={palette} onChange={(to) => set({ to })} />
      <div className="pair">
        <NumberField label="Retning" unit="°" value={stops.angle} step={15} onChange={(angle) => set({ angle: ((angle % 360) + 360) % 360 })} />
        <button onClick={() => style({ background: stops.from })}>Kun én farve</button>
      </div>
    </>
  )
}

function Selected({ info, palette, canvas, command, onReplaceImage, onPrototype, chart, codeError, codeOn, onAllowCode, elementCode, link }: Pick<Props, 'codeError' | 'codeOn' | 'onAllowCode' | 'elementCode' | 'link'> & {
  info: Info; palette: string[]; canvas: Props['canvas']; command: (name: string) => void; onReplaceImage: () => void; onPrototype: Props['onPrototype']; chart: ReactNode
}) {
  const [view, setView] = useState(lastView)
  const show = (next: typeof view) => {
    lastView = next
    setView(next)
  }
  // Ctrl+K åbner feltet til linket, uanset hvilken fane der er fremme.
  useEffect(() => {
    const open = () => {
      show('look')
      setTimeout(() => {
        const field = document.getElementById('link-to')
        field?.scrollIntoView({ block: 'center' })
        field?.focus()
      }, 30)
    }
    addEventListener('offstage-link', open)
    return () => removeEventListener('offstage-link', open)
  }, [])
  const style = (styles: Record<string, string>) => canvas()?.send('style', { styles, key: Object.keys(styles).join() })
  const geometry = (part: Record<string, number>) => canvas()?.send('geometry', part)
  const one = info.count === 1
  const media = info.kind === 'image' || info.kind === 'video'
  const fonts = FONTS.includes(info.font) ? FONTS : [info.font, ...FONTS]
  const weight = WEIGHTS.some(([w]) => w === info.weight) ? info.weight : 400
  const text = ['text', 'table'].includes(info.kind)

  if (info.locked) {
    return (
      <div className="design">
        <Section title="Låst">
          <p className="muted">Kan ikke flyttes eller ændres, før det er låst op.</p>
          <button onClick={() => command('lock')}><Icon name="unlock" />Lås op</button>
        </Section>
      </div>
    )
  }

  return (
    <>
      <div className="tabs">
        {VIEWS.filter(([id]) => id !== 'code' || (one && info.kind !== 'code')).map(([id, name, icon]) => (
          <button key={id} aria-pressed={view === id} onClick={() => show(id)}><Icon name={icon} size={16} />{name}{id === 'motion' && (info.step !== 0 || info.motion.effect !== 'none' || !!info.motion.loop) && <b className="dot" aria-label="har en animation" />}{id === 'code' && info.code && <b className="dot" aria-label="har kode" />}</button>
        ))}
      </div>
      <div className="design">
        {view === 'look' && (
          <>
            {info.hasText && (
              <Section title="Tekst">
                <select aria-label="Skrifttype" value={info.font} onChange={(e) => style({ 'font-family': e.target.value === 'system-ui' ? 'system-ui' : `"${e.target.value}", sans-serif` })}>
                  {fonts.map((f) => <option key={f} value={f}>{f === 'system-ui' ? 'Systemets skrift' : f}</option>)}
                </select>
                <div className="pair">
                  <select aria-label="Tykkelse" value={weight} onChange={(e) => style({ 'font-weight': e.target.value })}>
                    {WEIGHTS.map(([w, name]) => <option key={w} value={w}>{name}</option>)}
                  </select>
                  {text && <NumberField label="Str." value={info.size} min={4} max={800} onChange={(v) => style({ 'font-size': `${v}px` })} />}
                </div>
                <div className="toolset">
                  <div className="segment">
                    <Tool icon="bold" label="Fed" pressed={info.weight >= 600} onClick={() => style({ 'font-weight': info.weight >= 600 ? '400' : '700' })} />
                    <Tool icon="italic" label="Kursiv" pressed={info.italic} onClick={() => style({ 'font-style': info.italic ? 'normal' : 'italic' })} />
                    <Tool icon="underline" label="Understreget" pressed={info.underline} onClick={() => style({ 'text-decoration-line': info.underline ? 'none' : 'underline' })} />
                  </div>
                  <div className="segment">
                    <Tool icon="textLeft" label="Venstrestil teksten" pressed={info.align === 'left'} onClick={() => style({ 'text-align': 'left' })} />
                    <Tool icon="textCenter" label="Centrér teksten" pressed={info.align === 'center'} onClick={() => style({ 'text-align': 'center' })} />
                    <Tool icon="textRight" label="Højrestil teksten" pressed={info.align === 'right'} onClick={() => style({ 'text-align': 'right' })} />
                    <Tool icon="textJustify" label="Lige margener" pressed={info.align === 'justify'} onClick={() => style({ 'text-align': 'justify' })} />
                  </div>
                </div>
                {(info.listable || info.vertical) && (
                  <div className="toolset">
                    {info.listable ? (
                      <div className="segment">
                        <Tool icon="list" label="Punkter" pressed={info.list === 'ul'} onClick={() => command('bullets')} />
                        <Tool icon="numbers" label="Numre" pressed={info.list === 'ol'} onClick={() => command('numbers')} />
                      </div>
                    ) : <span />}
                    {info.vertical && (
                      <div className="segment">
                        <Tool icon="alignTop" label="Teksten øverst" pressed={info.vertical === 'top'} onClick={() => command('textTop')} />
                        <Tool icon="alignMiddle" label="Teksten i midten" pressed={info.vertical === 'middle'} onClick={() => command('textMiddle')} />
                        <Tool icon="alignBottom" label="Teksten nederst" pressed={info.vertical === 'bottom'} onClick={() => command('textBottom')} />
                      </div>
                    )}
                  </div>
                )}
                {info.kind === 'text' && (
                  <div className="pair">
                    <NumberField label="Linje" value={info.line} step={0.05} min={0.5} max={4} onChange={(v) => style({ 'line-height': String(v) })} />
                    <NumberField label="Spatiering" value={info.spacing} step={0.5} onChange={(v) => style({ 'letter-spacing': `${v}px` })} />
                  </div>
                )}
                <ColorField label="Farve" value={info.color} palette={palette} onChange={(color) => style({ color })} />
              </Section>
            )}

            {info.tint && (
              <Section title="Ikon">
                <ColorField label="Farve" value={info.color} palette={palette} onChange={(color) => style({ color })} />
                <NumberField label="Streg" value={info.stroke} step={0.25} min={0.25} max={6} onChange={(v) => style({ 'stroke-width': String(v) })} />
              </Section>
            )}

            {info.kind === 'table' && one && (
              <Section title="Tabel">
                <div className="buttons">
                  <button onClick={() => command('rowAdd')}><Icon name="rowAdd" />Række</button>
                  <button onClick={() => command('columnAdd')}><Icon name="columnAdd" />Kolonne</button>
                </div>
                <div className="buttons">
                  <button onClick={() => command('rowDelete')}><Icon name="trash" />Række</button>
                  <button onClick={() => command('columnDelete')}><Icon name="trash" />Kolonne</button>
                </div>
                <p className="muted">Gælder den celle, du klikkede på. Dobbeltklik for at skrive, og brug Tab til næste celle.</p>
              </Section>
            )}

            {info.chart && one && chart}

            {info.prototype && one && (
              <Section title="Prototype">
                <p className="muted link" title={info.prototype.url}>{info.prototype.url.replace(/^https?:\/\//, '')}</p>
                <p className="muted">Vises altid som {info.prototype.size.replace('x', ' × ')}. Klik på den, eller tryk P, når du præsenterer.</p>
                <button onClick={() => onPrototype('edit')}><Icon name="edit" />Ret link og skærm</button>
                <button onClick={() => onPrototype('picture')}><Icon name="refresh" />Tag nyt billede</button>
                <button onClick={() => onPrototype('try')}><Icon name="join" />Åbn og log ind</button>
              </Section>
            )}

            {info.kind === 'code' && one && (
              <Section title="Kode">
                {codeError && <p className="alert" role="alert"><strong>{codeError.line > 0 ? `Fejl på linje ${codeError.line}: ` : 'Fejl: '}</strong>{codeError.message}</p>}
                {!codeOn && <button onClick={onAllowCode}><Icon name="check" />Godkend koden</button>}
                <button className="strong" onClick={() => command('text')}><Icon name="code" />Redigér kode</button>
                <button onClick={() => canvas()?.send('codeRestart')}><Icon name="reset" />Start forfra</button>
                <p className="muted">Hjørnerne gør indholdet større. Siderne giver koden mere plads.</p>
              </Section>
            )}

            {info.media && one && (
              <Section title="Afspilning">
                {([['auto', 'Start, når slidet vises'], ['loop', 'Gentag'], ['muted', 'Lydløs'], ['controls', info.kind === 'audio' ? 'Vis afspilleren for publikum' : 'Vis knapper']] as const).map(([name, label]) => (
                  <label key={name} className="check">
                    <input type="checkbox" checked={info.media![name]} onChange={(e) => canvas()?.send('media', { name, on: e.target.checked })} />
                    {label}
                  </label>
                ))}
                {info.kind === 'audio' && <button onClick={onReplaceImage}><Icon name="replace" />Udskift</button>}
                {info.media.auto && info.step > 0 && <p className="muted">Kommer den frem ved et klik, begynder den først der.</p>}
              </Section>
            )}

            {media && one && !info.prototype && (
              <Section title={info.kind === 'image' ? 'Billede' : 'Video'}>
                <div className="buttons">
                  <button onClick={onReplaceImage}><Icon name="replace" />Udskift</button>
                  {(info.crop || info.cropable) && <button aria-pressed={!!info.crop?.on} onClick={() => command('crop')}><Icon name={info.crop?.on ? 'check' : 'crop'} />{info.crop?.on ? 'Færdig' : 'Beskær'}</button>}
                </div>
                {info.crop ? (
                  <>
                    <label className="line"><span>Zoom</span><input type="range" min={100} max={400} value={Math.min(400, info.crop.zoom)} onChange={(e) => canvas()?.send('cropZoom', { zoom: Number(e.target.value) / 100 })} /></label>
                    {info.crop.on && <p className="muted">Træk i kanterne for at beskære, og træk i billedet for at flytte det. Tryk Enter, når du er færdig.</p>}
                    <button onClick={() => command('cropReset')}><Icon name="reset" />Vis hele billedet</button>
                  </>
                ) : (
                  <div className="segment wide">
                    <button aria-pressed={info.fit === 'cover'} onClick={() => style({ 'object-fit': 'cover' })}>Fyld rammen</button>
                    <button aria-pressed={info.fit === 'contain'} onClick={() => style({ 'object-fit': 'contain' })}>Vis det hele</button>
                  </div>
                )}
              </Section>
            )}

            {info.spot && (
              <Section title="Plads til billede">
                <button className="strong" onClick={onReplaceImage}><Icon name="image" />Vælg billede</button>
                <p className="muted">Pladsen kan kun ses her. Publikum ser den ikke, før der er et billede i.</p>
              </Section>
            )}

            {!media && info.kind !== 'audio' && info.kind !== 'code' && !info.tint && !info.spot && (
              <Section title="Udfyldning">
                {info.stops ? <Gradient stops={info.stops} palette={palette} style={style} /> : (
                  <ColorField label="" value={info.gradient ? '' : info.fill} palette={palette} onChange={(background) => style({ background })} onClear={() => style({ background: 'none' })} />
                )}
                {info.kind !== 'text' && !info.stops && !info.gradient && info.fill && (
                  <button onClick={() => style({ background: gradient({ angle: 135, from: info.fill, to: palette.find((c) => c !== info.fill && c !== '#ffffff') ?? '#ffffff' }) })}><Icon name="transition" />Lav farveovergang</button>
                )}
              </Section>
            )}

            {one && info.kind !== 'code' && !info.prototype && !info.spot && <Section title="Link">{link}</Section>}

            <Section title="Kant og effekt">
              <div className="pair">
                <NumberField label="Kant" value={info.border} min={0} max={200} onChange={(v) => style({ 'border-width': `${v}px`, 'border-style': v ? 'solid' : 'none' })} />
                <NumberField label="Hjørner" value={info.radius} min={0} onChange={(v) => style({ 'border-radius': `${v}px` })} />
              </div>
              {info.border > 0 && <ColorField label="Kantfarve" value={info.borderColor} palette={palette} onChange={(v) => style({ 'border-color': v })} />}
              <div className="pair">
                <NumberField label="Synlig" unit="%" value={info.opacity} min={0} max={100} onChange={(v) => style({ opacity: String(v / 100) })} />
                <button aria-pressed={info.shadow} onClick={() => style({ 'box-shadow': info.shadow ? 'none' : '0 16px 48px rgb(0 0 0 / .28)' })}><Icon name="shadow" />Skygge</button>
              </div>
            </Section>
          </>
        )}

        {view === 'place' && (
          <>
            {info.fixed ? (
              <Section title="Position">
                <p className="muted">Positionen er låst, så det bliver, hvor det er. Resten kan stadig ændres.</p>
                <button onClick={() => command('lock')}><Icon name="unlock" />Lås op</button>
              </Section>
            ) : <>
            <Section title="Position og størrelse">
              <div className="pair">
                <NumberField label="X" value={info.x} onChange={(x) => geometry({ x })} />
                <NumberField label="Y" value={info.y} onChange={(y) => geometry({ y })} />
              </div>
              {one && (
                <>
                  <div className="pair">
                    <NumberField label="Bredde" value={info.w} min={1} onChange={(w) => geometry({ w })} />
                    {info.kind !== 'text' && <NumberField label="Højde" value={info.h} min={1} onChange={(h) => geometry({ h })} />}
                  </div>
                  <NumberField label="Rotation" unit="°" value={info.angle} onChange={(angle) => geometry({ angle })} />
                </>
              )}
            </Section>
            <Section title={info.units === 1 ? 'Justér efter slidet' : 'Justér efter hinanden'}>
              <div className="toolset">
                <div className="segment">
                  <Tool icon="alignLeft" label="Venstre" onClick={() => command('alignLeft')} />
                  <Tool icon="alignCenter" label="Midt, vandret" onClick={() => command('alignCenter')} />
                  <Tool icon="alignRight" label="Højre" onClick={() => command('alignRight')} />
                </div>
                <div className="segment">
                  <Tool icon="alignTop" label="Top" onClick={() => command('alignTop')} />
                  <Tool icon="alignMiddle" label="Midt, lodret" onClick={() => command('alignMiddle')} />
                  <Tool icon="alignBottom" label="Bund" onClick={() => command('alignBottom')} />
                </div>
              </div>
              {info.units > 2 && (
                <div className="buttons">
                  <button onClick={() => command('distributeX')}><Icon name="spreadX" />Fordel vandret</button>
                  <button onClick={() => command('distributeY')}><Icon name="spreadY" />Fordel lodret</button>
                </div>
              )}
            </Section>
            </>}
            <Section title="Rækkefølge">
              <div className="buttons">
                <button onClick={() => command('front')}><Icon name="front" />Forrest</button>
                <button onClick={() => command('back')}><Icon name="back" />Bagerst</button>
              </div>
              <div className="buttons">
                <button onClick={() => command('forward')}><Icon name="up" />Et lag frem</button>
                <button onClick={() => command('backward')}><Icon name="arrowDown" />Et lag tilbage</button>
              </div>
            </Section>
          </>
        )}

        {view === 'code' && (one && info.kind !== 'code' ? elementCode : <p className="muted" style={{ paddingTop: 16 }}>{info.kind === 'code' ? 'Et kodeelement har sin kode under Udseende.' : 'Vælg ét element ad gangen for at give det kode.'}</p>)}

        {view === 'motion' && (
          <MotionPanel info={info} canvas={canvas} number={(props) => <NumberField {...props} />} section={(title, children) => <Section title={title}>{children}</Section>} />
        )}
      </div>
    </>
  )
}
