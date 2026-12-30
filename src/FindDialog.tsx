import { useMemo, useState } from 'react'
import type { Deck } from './deck'
import { Icon } from './ui/Icon'
import { Dialog } from './Dialog'
import { find, replaceAll } from './find'

type Props = { deck: Deck; onGo: (slide: string) => void; onReplace: (edit: (deck: Deck) => Deck) => void; onClose: () => void }

export function FindDialog({ deck, onGo, onReplace, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [to, setTo] = useState('')
  const [exact, setExact] = useState(false)
  const [done, setDone] = useState('')
  const hits = useMemo(() => find(deck, query, exact), [deck, query, exact])
  return (
    <Dialog title="Søg og erstat" onClose={onClose}>
      <input className="name" autoFocus aria-label="Søg efter" placeholder="Søg i alle slides og noter" value={query} onChange={(e) => { setQuery(e.target.value); setDone('') }} />
      <div className="row grow">
        <input className="name" aria-label="Erstat med" placeholder="Erstat med" value={to} onChange={(e) => setTo(e.target.value)} />
        <button disabled={!hits.length} onClick={() => {
          onReplace((d) => replaceAll(d, query, to, exact))
          setDone(`Rettet ${hits.length} ${hits.length === 1 ? 'sted' : 'steder'}. Fortryd bringer det gamle tilbage.`)
        }}><Icon name="replace" />{to ? 'Erstat alle' : 'Fjern alle'}</button>
      </div>
      <label className="switch plain"><input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} />Skeln mellem store og små bogstaver</label>
      {done ? <p role="status">{done}</p> : query.trim() && <p className="muted">{hits.length ? `${hits.length} ${hits.length === 1 ? 'resultat' : 'resultater'}` : 'Ingen resultater'}</p>}
      {hits.length > 0 && (
        <ul className="hits">
          {hits.slice(0, 200).map((h, i) => (
            <li key={i}><button className="quiet" onClick={() => { onGo(h.slide); onClose() }}>
              <span className="muted">{h.index + 1}{h.where === 'notes' && ' · note'}</span>
              <span>{h.before}<mark>{h.match}</mark>{h.after}</span>
            </button></li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
