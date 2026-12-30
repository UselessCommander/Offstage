import { useMemo, useState } from 'react'
import { Icon, Tool } from '../ui/Icon'
import type { Deck } from '../deck'
import { type Chart, chartInner, makeChart, readChart, renew } from './chart'
import { type Dataset, format, listed, type Question } from './survey'
import type { DataStore } from './useData'

type Props = {
  data: DataStore
  deck: Deck
  onInsert: (set: Dataset, question: Question) => void
  onSlides: (set: Dataset, questions: Question[]) => void
  onImport: () => void
  onUpdate: (set: Dataset, pick: boolean) => void
  /** Lægger bibliotekets tal ind på de diagrammer, der ligger på slides. */
  onSpread: (set: Dataset) => void
}

const NAMES: Record<Question['type'], string> = { single: 'Vælg én', multi: 'Vælg flere', scale: 'Skala', matrix: 'Skema', number: 'Tal', values: 'Tabel' }
const WHY = { person: 'navn, mail eller id', text: 'fritekst', empty: 'uden svar', other: 'tidspunkt eller andet' }

/** Hvilke slides hvert spørgsmål ligger på. */
function usedOn(deck: Deck) {
  const used = new Map<string, number[]>()
  const charts: Chart[] = []
  deck.slides.forEach((slide, i) => {
    if (!slide.html.includes('data-chart')) return
    for (const el of new DOMParser().parseFromString(slide.html, 'text/html').querySelectorAll('[data-chart]')) {
      const c = readChart(el.getAttribute('data-chart'))
      if (c) charts.push(c)
      if (c) used.set(`${c.set} ${c.key}`, [...(used.get(`${c.set} ${c.key}`) ?? []), i + 1])
    }
  })
  return { used, charts }
}

export function DataPanel({ data, deck, onInsert, onSlides, onImport, onUpdate, onSpread }: Props) {
  const { sets, shown } = data
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [deleting, setDeleting] = useState(false)
  const { used, charts } = useMemo(() => usedOn(deck), [deck])

  if (!shown) {
    return (
      <div className="data-empty">
        <Icon name="chart" size={34} />
        <p><strong>Lav diagrammer af et spørgeskema</strong></p>
        <p className="muted">Vælg en Excel- eller CSV-fil, fx fra Forms, Google eller SurveyMonkey. Hvert spørgsmål bliver til et diagram, og du vælger selv, hvilke der skal på et slide.</p>
        <button className="primary" onClick={onImport}><Icon name="upload" />Importér fil</button>
        <p className="muted">Kun optællingerne bliver gemt. Navne, mails og de enkelte svar bliver i filen.</p>
      </div>
    )
  }

  const { set } = shown
  const all = listed(set)
  // Præsentationen kan være fra før, der kom flere svar.
  const byKey = new Map(set.questions.flatMap((q) => [q, ...(q.parts ?? [])]).map((q) => [q.key, q]))
  const old = charts.filter((c) => {
    const q = c.set === set.id && byKey.get(c.key)
    return q && JSON.stringify(renew(c, q)) !== JSON.stringify(c)
  }).length
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const visible = all.filter((q) => words.every((w) => `${q.title} ${q.items?.join(' ') ?? ''}`.toLowerCase().includes(w)))
  const chosen = all.filter((q) => picked.includes(q.key))
  const skipped = Object.entries(WHY).flatMap(([why, name]) => {
    const list = set.skipped.filter((s) => s.why === why)
    return list.length ? [{ name, list }] : []
  })

  return (
    <div className="data">
      <div className="data-head">
        <div className="row">
          <select aria-label="Datasæt" value={set.id} onChange={(e) => { data.select(e.target.value); setPicked([]); setDeleting(false) }}>
            {sets.map((s) => <option key={s.set.id} value={s.set.id}>{s.set.title}</option>)}
          </select>
          <Tool icon="upload" label="Importér en fil mere" onClick={onImport} />
        </div>
        <p className="muted">{set.answers ? `${format(set.answers)} svar · ` : ''}hentet {new Date(set.read).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })}</p>
        {shown.changed && <p className="data-new">Filen er ændret. <button onClick={() => onUpdate(set, false)}><Icon name="refresh" />Hent nye tal</button></p>}
        {!shown.changed && old > 0 && <p className="data-new">{old} {old === 1 ? 'diagram bruger' : 'diagrammer bruger'} ældre tal. <button onClick={() => onSpread(set)}><Icon name="refresh" />Opdatér</button></p>}
        {all.length > 5 && <input type="search" placeholder="Søg i spørgsmål" aria-label="Søg i spørgsmål" value={query} onChange={(e) => setQuery(e.target.value)} />}
      </div>

      <ul className="questions">
        {visible.map((q) => {
          const slides = used.get(`${set.id} ${q.key}`)
          const whole = set.questions.find((w) => w.parts?.some((p) => p.key === q.key) && w.split)
          const chart = { ...makeChart(set.id, q, [], '#ffffff'), view: { ...q.view, showTitle: false, showN: false } }
          return (
            <li key={q.key}>
              <label className="question">
                <input type="checkbox" checked={picked.includes(q.key)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, q.key] : p.filter((k) => k !== q.key)))} />
                <strong>{q.title}</strong>
              </label>
              <button className="mini-chart" title="Sæt ind på slidet" aria-label={`Sæt ind: ${q.title}`} onClick={() => onInsert(set, q)}>
                {/* Alt fra filen er gjort til ren tekst i chartInner. */}
                <span dangerouslySetInnerHTML={{ __html: chartInner(chart) }} />
              </button>
              <div className="question-foot">
                <span className="muted">{NAMES[q.type]}{slides ? ` · På slide ${[...new Set(slides)].join(', ')}` : ''}</span>
                {q.parts && <button className="quiet" onClick={() => data.change(set, q.key, (x) => ({ ...x, split: true }))}><Icon name="split" size={16} />Del op</button>}
                {whole && whole.parts![0].key === q.key && <button className="quiet" onClick={() => data.change(set, whole.key, (x) => ({ ...x, split: false }))}><Icon name="group" size={16} />Saml</button>}
              </div>
            </li>
          )
        })}
        {!visible.length && <li className="muted">Ingen spørgsmål passer til søgningen.</li>}
        <li className="data-foot">
          {skipped.length > 0 && (
            <details>
              <summary>{set.skipped.length} {set.skipped.length === 1 ? 'kolonne' : 'kolonner'} er ikke vist</summary>
              {skipped.map(({ name, list }) => <p key={name} className="muted">{name.replace(/^./, (c) => c.toUpperCase())}: {list.map((s) => s.title).join(', ')}</p>)}
            </details>
          )}
          <div className="row">
            <button onClick={() => onUpdate(set, true)}><Icon name="refresh" />Opdatér fra ny fil</button>
            {deleting
              ? <button onClick={() => { setDeleting(false); void data.remove(set.id) }}>Ja, slet</button>
              : <button onClick={() => setDeleting(true)}><Icon name="trash" />Slet datasæt</button>}
          </div>
          {deleting && <p className="muted">Diagrammer på dine slides bliver liggende, men kan ikke opdateres.</p>}
          {shown.missing && <p className="muted">Filen er flyttet eller slettet. Diagrammerne virker stadig.</p>}
        </li>
      </ul>

      {chosen.length > 0 && (
        <div className="data-pick">
          <button className="primary" onClick={() => { onSlides(set, chosen); setPicked([]) }}><Icon name="slides" />Lav {chosen.length} {chosen.length === 1 ? 'slide' : 'slides'}</button>
          <button className="quiet" onClick={() => setPicked([])}>Fravælg</button>
        </div>
      )}
    </div>
  )
}
