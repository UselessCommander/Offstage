import type { Code } from '../deck'
import { Icon } from '../ui/Icon'
import { BLANK, type CodeSize, EXAMPLES } from './examples'

/** Sidepanelet, hvor kodeelementer bliver sat ind. */
export function CodePanel({ onInsert }: { onInsert: (code: Code & CodeSize, open: boolean) => void }) {
  return (
    <div className="pad">
      <div className="big-actions">
        <button onClick={() => onInsert(BLANK, true)}><Icon name="code" size={24} /><span><strong>Nyt kodeelement</strong>Skriv selv, eller sæt kode ind fra en AI</span></button>
      </div>
      <h3>Eksempler</h3>
      <div className="big-actions">
        {EXAMPLES.map((e) => <button key={e.name} onClick={() => onInsert(e, false)}><Icon name="wand" size={22} /><span><strong>{e.name}</strong>{e.text}</span></button>)}
      </div>
      <p className="muted">Dobbeltklik på et kodeelement for at rette koden.</p>
    </div>
  )
}
