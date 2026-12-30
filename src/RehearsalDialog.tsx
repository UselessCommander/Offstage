import { useState } from 'react'
import { type Deck, formatTime } from './deck'
import { Dialog } from './Dialog'
import { titleOf } from './LinkField'
import { forgetRuns, latest, runsOf } from './rehearsal'
import { Icon } from './ui/Icon'

/** "1 min. 20 sek." */
const words = (ms: number) => {
  const s = Math.round(Math.abs(ms) / 1000)
  return [s >= 60 && `${Math.floor(s / 60)} min.`, (s % 60 || s < 60) && `${s % 60} sek.`].filter(Boolean).join(' ')
}
const change = (ms: number) => (Math.abs(ms) < 1000 ? '' : `${ms > 0 ? '+' : '−'}${formatTime(ms)}`)
const day = (at: number) => new Date(at).toLocaleString('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Hvor lang tid hvert slide tog, og hvordan det går i forhold til sidst. */
export function RehearsalDialog({ deck, onMinutes, onSlide, onAgain, onClose }: {
  deck: Deck
  onMinutes: (minutes: number | undefined) => void
  onSlide: (id: string) => void
  onAgain: () => void
  onClose: () => void
}) {
  const [runs, setRuns] = useState(() => runsOf(deck))
  const [at, setAt] = useState(runs.length - 1)
  const [asking, setAsking] = useState(false)
  const run = runs[at]
  if (!run) return (
    <Dialog title="Øvelser" onClose={onClose}>
      <p>Du har ikke øvet den her præsentation endnu.</p>
      <div className="row"><button className="primary" onClick={onAgain}><Icon name="timer" />Øv nu</button></div>
    </Dialog>
  )
  const before = latest(runs.slice(0, at))
  const shown = deck.slides.map((s, i) => ({ id: s.id, number: i + 1, name: titleOf(s.html, 90) || 'Uden overskrift', hidden: s.hidden, ms: run.times[s.id] ?? 0, was: before?.times[s.id] ?? 0 })).filter((s) => s.ms || !s.hidden)
  const most = Math.max(...shown.map((s) => s.ms), 1)
  const limit = (deck.minutes ?? 0) * 60000
  const over = limit ? run.total - limit : 0
  const reached = shown.filter((s) => s.ms)
  /** Slidet, øvelsen blev stoppet på, blev ikke gjort færdigt. */
  const cut = run.done ? '' : reached.at(-1)?.id
  const long = [...reached].sort((a, b) => b.ms - a.ms).slice(0, 2)
  const given = deck.minutes === 1 ? 'dit ene minut' : `dine ${deck.minutes} minutter`
  const verdict = !limit ? '' : !run.done ? '' : Math.abs(over) < 1000 ? `Lige præcis ${given}.` : over > 0 ? `${words(over)} over ${given}.` : `${words(over)} tilbage af ${given}.`

  return (
    <Dialog title="Sådan gik øvelsen" className="rehearsal" onClose={onClose}>
      <div className="rehearsal-head">
        <strong data-over={(over > 999) || undefined}>{formatTime(run.total)}</strong>
        <div>
          {!run.done && <p>Du stoppede på slide {reached.at(-1)?.number ?? 1} af {deck.slides.length}.{over > 999 && ` Du er allerede ${words(over)} over tiden.`}</p>}
          {verdict && <p>{verdict}</p>}
          {run.done && over > 999 && long.length > 1 && <p className="muted">Mest tid gik med slide {long[0].number} og {long[1].number}, så prøv at korte dem først.</p>}
          <label className="minutes">Du har
            <input type="number" aria-label="Minutter til oplægget" min={0} max={600} placeholder="–" value={deck.minutes ?? ''} onChange={(e) => onMinutes(Math.min(600, Math.max(0, Math.round(Number(e.target.value)))) || undefined)} />
            {deck.minutes === 1 ? 'minut' : 'minutter'}
          </label>
        </div>
      </div>
      <table data-compared={!!before || undefined}>
        <thead><tr><th>Slide</th><th><span className="sr">Andel</span></th><th>Tid</th>{before && <th>Fra sidst</th>}</tr></thead>
        <tbody>
          {shown.map((s) => (
            <tr key={s.id} data-missed={!s.ms || undefined}>
              <td><button onClick={() => onSlide(s.id)} title="Gå til slidet"><span>{s.number}</span>{s.name}</button></td>
              <td><i style={{ width: `${(s.ms / most) * 100}%` }} /></td>
              <td>{s.ms ? formatTime(s.ms) : 'Ikke vist'}</td>
              {before && <td className="muted">{s.ms && s.was && s.id !== cut ? change(s.ms - s.was) : ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {runs.length > 1 && (
        <label className="rehearsal-runs">
          <span className="muted">Vis</span>
          <select value={at} onChange={(e) => { setAt(Number(e.target.value)); setAsking(false) }}>
            {runs.map((r, i) => <option key={r.at} value={i}>{`${day(r.at)} – ${formatTime(r.total)}${r.done ? '' : ', ikke færdig'}`}</option>).reverse()}
          </select>
        </label>
      )}
      <div className="row">
        <button className="primary" onClick={onAgain}><Icon name="timer" />Øv igen</button>
        {asking ? (
          <>
            <button onClick={() => { forgetRuns(deck); setRuns([]); onClose() }}><Icon name="trash" />Ja, slet {runs.length > 1 ? `alle ${runs.length}` : 'den'}</button>
            <button onClick={() => setAsking(false)}>Behold</button>
          </>
        ) : <button onClick={() => setAsking(true)}><Icon name="trash" />Slet øvelser</button>}
      </div>
    </Dialog>
  )
}
