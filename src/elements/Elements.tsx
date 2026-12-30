import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../ui/Icon'
import { type Icon as Drawing, iconHtml, loadIcons, searchIcons } from './icons'
import { type Colors, emptyTable, LAYOUTS, LINES, SHAPES, shapeHtml, tableHtml } from './shapes'

type Props = { colors: Colors; onInsert: (html: string, many?: boolean) => void }
const TABS = [['shapes', 'Former', 'shapes'], ['icons', 'Ikoner', 'smile'], ['layouts', 'Opstilling', 'layout'], ['table', 'Tabel', 'table']] as const
type Tab = (typeof TABS)[number][0]
let last: Tab = 'shapes'

/** Alt det, der kan sættes ind ud over tekst og billeder. */
export function Elements({ colors, onInsert }: Props) {
  const [tab, setTab] = useState<Tab>(last)
  useEffect(() => { last = tab }, [tab])
  const insert = onInsert

  return (
    <div className="elements">
      <div className="tabs">{TABS.map(([id, name, icon]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon name={icon} size={17} />{name}</button>)}</div>
      {tab === 'shapes' && (
        <div className="scroll">
          <div className="tiles">{SHAPES.map((s) => <Shape key={s.id} shape={s} onPick={() => insert(shapeHtml(s, colors))} />)}</div>
          <h3>Linjer og pile</h3>
          <div className="tiles">{LINES.map((s) => <Shape key={s.id} shape={s} onPick={() => insert(shapeHtml(s, colors))} />)}</div>
          <p className="muted">Dobbeltklik på en form for at skrive i den.</p>
        </div>
      )}
      {tab === 'icons' && <Icons onPick={(icon) => insert(iconHtml(icon, 200))} />}
      {tab === 'layouts' && (
        <div className="scroll layouts">
          {LAYOUTS.map((l) => (
            <button key={l.id} onClick={() => insert(l.make(colors), true)}>
              <span className="mini-layout" style={{ background: colors.paper, color: colors.ink }} aria-hidden><span dangerouslySetInnerHTML={{ __html: l.make(colors) }} /></span>
              {l.name}
            </button>
          ))}
        </div>
      )}
      {tab === 'table' && <TableSize onPick={(rows, columns) => insert(tableHtml(emptyTable(rows, columns), true, colors))} />}
    </div>
  )
}

function Shape({ shape: s, onPick }: { shape: (typeof SHAPES)[number]; onPick: () => void }) {
  const scale = 40 / Math.max(s.w, s.h)
  return (
    <button title={s.name} aria-label={s.name} onClick={onPick}>
      <i style={{
        width: s.w * scale, height: Math.max(2, s.h * scale), background: s.css === 'dashed' ? 'repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 10px)' : 'currentColor',
        clipPath: s.clip && `polygon(${s.clip})`, borderRadius: s.id === 'rounded' ? 5 : s.id === 'circle' ? '50%' : s.id === 'half' ? '40px 40px 0 0' : undefined,
      }} />
    </button>
  )
}

function Icons({ onPick }: { onPick: (icon: Drawing) => void }) {
  const [icons, setIcons] = useState<Drawing[]>([])
  const [query, setQuery] = useState('')
  useEffect(() => { void loadIcons().then(setIcons) }, [])
  const found = useMemo(() => searchIcons(icons, query), [icons, query])
  return (
    <>
      <input className="search" autoFocus placeholder="Søg, fx hjerne eller samarbejde" aria-label="Søg i ikoner" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="scroll">
        <div className="tiles">
          {found.map((icon) => (
            <button key={icon.name} title={icon.name} aria-label={icon.name} onClick={() => onPick(icon)}>
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: icon.inner }} />
            </button>
          ))}
        </div>
        {icons.length > 0 && !found.length && <p className="muted">Ingen ikoner passer. Prøv et andet ord, gerne på engelsk.</p>}
      </div>
    </>
  )
}

function TableSize({ onPick }: { onPick: (rows: number, columns: number) => void }) {
  const [size, setSize] = useState([3, 3])
  return (
    <div className="table-size">
      <div onPointerLeave={() => setSize([3, 3])}>
        {Array.from({ length: 48 }, (_, i) => {
          const [r, c] = [Math.floor(i / 8) + 1, (i % 8) + 1]
          return <button key={i} aria-label={`${r} rækker og ${c} kolonner`} data-on={r <= size[0] && c <= size[1]} onPointerEnter={() => setSize([r, c])} onFocus={() => setSize([r, c])} onClick={() => onPick(r, c)} />
        })}
      </div>
      <p>{size[0]} {size[0] === 1 ? 'række' : 'rækker'} × {size[1]} {size[1] === 1 ? 'kolonne' : 'kolonner'}</p>
      <p className="muted">Du kan også kopiere celler fra Excel og sætte dem direkte ind på slidet.</p>
    </div>
  )
}
