import { useEffect, useState } from 'react'
import { Icon, type IconName } from '../ui/Icon'
import { type Chart, restyle } from './chart'
import { type Kind, kinds, type View } from './survey'

const NAMES: Record<Kind, string> = { bars: 'Vandret', columns: 'Lodret', split: 'Delt bjælke', stacked: 'Skema', number: 'Stort tal' }

const LOOKS: Record<Kind, IconName> = { bars: 'bars', columns: 'columns', split: 'stacked', stacked: 'stacked', number: 'number' }

type Props = {
  chart: Chart
  /** Spørgsmålet findes i biblioteket på denne computer. */
  known: boolean
  onChange: (chart: Chart) => void
  onStandard: () => void
}

export function ChartSection({ chart, known, onChange, onStandard }: Props) {
  const { view } = chart
  const [title, setTitle] = useState(chart.title)
  const [saved, setSaved] = useState(false)
  useEffect(() => setTitle(chart.title), [chart.title, chart.key])
  useEffect(() => setSaved(false), [chart])
  const set = (part: Partial<View>) => onChange(restyle(chart, part))
  const all = kinds(chart)
  const toggle = (label: string, on: boolean, act: () => void) => <button aria-pressed={on} onClick={act}>{label}</button>
  const rename = () => { if (title.trim() && title !== chart.title) onChange({ ...chart, title: title.trim() }) }

  return (
    <section>
      <h2>Diagram</h2>
      <label className="stack">
        <span className="muted">Titel</span>
        <textarea rows={2} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
      </label>
      {all.length > 1 && <div className="actions even">{all.map((k) => <button key={k} aria-pressed={view.kind === k} onClick={() => set({ kind: k, ...(k === 'number' && view.highlight < 0 && { highlight: 0 }) })}><Icon name={LOOKS[k]} />{NAMES[k]}</button>)}</div>}
      {chart.type !== 'values' && (
        <div className="segment wide">
          {toggle('Procent', view.unit === 'percent', () => set({ unit: 'percent' }))}
          {toggle('Antal', view.unit === 'count', () => set({ unit: 'count' }))}
        </div>
      )}
      <div className="buttons">
        {toggle('Vis titel', view.showTitle, () => set({ showTitle: !view.showTitle }))}
        {chart.type !== 'values' && toggle('Vis antal svar', view.showN, () => set({ showN: !view.showN }))}
      </div>
      <label className="stack">
        <span className="muted">{view.kind === 'number' ? 'Svar' : 'Fremhæv'}</span>
        <select value={view.highlight} onChange={(e) => set({ highlight: Number(e.target.value) })}>
          {view.kind !== 'number' && <option value={-1}>Ingen</option>}
          {chart.labels.map((l, i) => <option key={l} value={i}>{l}</option>)}
        </select>
      </label>
      <label className="color">
        <span>Farve</span>
        <input type="color" aria-label="Farve på diagrammet" value={chart.accent} onChange={(e) => set({ color: e.target.value })} />
      </label>
      {known && <button disabled={saved} onClick={() => { onStandard(); setSaved(true) }}><Icon name={saved ? 'check' : 'save'} />{saved ? 'Gemt i biblioteket' : 'Gem udseende i biblioteket'}</button>}
      <p className="muted">Næste gang du bruger spørgsmålet, ser det ud som her.</p>
    </section>
  )
}
