import type { CodeError } from '../Canvas'
import type { Code } from '../deck'
import { SharedTextarea } from '../SharedTextarea'
import { Icon } from '../ui/Icon'
import { indent, KeepSnippet } from './CodeDialog'

export const EMPTY: Code = { html: '', css: '', js: '' }
const STARTS = [['show', 'Når slidet vises'], ['next', 'Ved næste klik i præsentationen'], ['click', 'Ved klik på elementet'], ['hover', 'Når musen er over elementet']] as const

/** Fanen Kode på almindelige elementer: CSS og JavaScript, der kører, når der præsenteres. */
export function ElementCode({ code, error, playing, run, onChange, onPlay, onRemove, onAllow, onKeep }: {
  code: Code | null
  error: CodeError | null
  playing: boolean
  /** Falsk, når koden er fra andre og ikke er godkendt. */
  run: boolean
  onChange: (code: Code) => void
  onPlay: () => void
  onRemove: () => void
  onAllow: () => void
  onKeep: (name: string) => void
}) {
  const now = code ?? EMPTY
  const has = !!(now.css.trim() || now.js.trim())
  return (
    <div className="element-code" onKeyDown={indent}>
      <section>
        <h2>CSS</h2>
        <SharedTextarea label="CSS" code value={now.css} placeholder={'element {\n  animation: zoom 12s ease-out both;\n}'} onChange={(css) => onChange({ ...now, css })} />
        <p className="muted">Gælder kun elementet og det, der ligger i det. <code>element</code> er elementet selv.</p>
      </section>
      <section>
        <h2>JavaScript</h2>
        <SharedTextarea label="JavaScript" code value={now.js} placeholder={"element.animate(…)"} onChange={(js) => onChange({ ...now, js })} />
        <p className="muted">Variablen <code>element</code> er elementet på slidet.</p>
      </section>
      <section>
        <label className="line">
          <span>Start</span>
          <select value={now.start || 'show'} disabled={!has} onChange={(e) => onChange({ ...now, start: e.target.value === 'show' ? '' : e.target.value })}>
            {STARTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {!run && has ? <button onClick={onAllow}><Icon name="check" />Godkend koden</button> : (
          <button className={playing ? '' : 'strong'} disabled={!has} onClick={onPlay}><Icon name={playing ? 'stop' : 'play'} />{playing ? 'Stop og nulstil' : 'Afspil'}</button>
        )}
        {has && <KeepSnippet onKeep={onKeep} />}
        {code && <button onClick={onRemove}><Icon name="trash" />Fjern koden</button>}
        {error && <p className="alert" role="alert"><strong>{error.line > 0 ? `Fejl på linje ${error.line}: ` : 'Fejl: '}</strong>{error.message}</p>}
        <p className="muted">Koden ændrer aldrig det, der er gemt. Du kan stadig rette teksten eller skifte billedet.</p>
      </section>
    </div>
  )
}
