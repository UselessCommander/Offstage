import logo from './logo.svg'
import { Icon, type IconName } from './ui/Icon'

export type Insert = 'slide' | 'text' | 'media' | 'shapes' | 'icons' | 'table' | 'layouts' | 'data' | 'code'
export type Side = 'slides' | 'insert' | 'style' | 'layers' | 'comments' | 'ai' | Insert
type Named = { name: string; icon: IconName }
const MAIN: Record<Exclude<Side, Insert>, Named> = {
  slides: { name: 'Slides', icon: 'slides' },
  insert: { name: 'Indsæt', icon: 'plus' },
  style: { name: 'Stil', icon: 'palette' },
  layers: { name: 'Lag', icon: 'layers' },
  comments: { name: 'Kommentarer', icon: 'comment' },
  ai: { name: 'AI', icon: 'ai' },
}
/** Undersiderne i Indsæt. */
export const INSERTS: Record<Insert, Named> = {
  slide: { name: 'Nyt slide', icon: 'slide' },
  text: { name: 'Tekst', icon: 'type' },
  media: { name: 'Brugte billeder', icon: 'overview' },
  shapes: { name: 'Former og pile', icon: 'shapes' },
  icons: { name: 'Ikoner', icon: 'smile' },
  table: { name: 'Tabel', icon: 'table' },
  layouts: { name: 'Opstillinger', icon: 'layout' },
  data: { name: 'Data og diagrammer', icon: 'chart' },
  code: { name: 'Kode og snippets', icon: 'code' },
}
export const SIDES: Record<Side, Named> = { ...MAIN, ...INSERTS }
export const isInsert = (side: Side | null): side is Insert => !!side && side in INSERTS

/** Hovedmenuen. Et klik på det, der allerede er åbent, folder panelet ind. Fra en underside går Indsæt tilbage til listen. */
export function Rail({ side, viewing, comments, ai, homeDisabled, onSide, onHome }: {
  side: Side | null
  /** Ser du kun med hos andre, er der ikke noget at sætte ind. */
  viewing: boolean
  comments: number
  ai: boolean
  homeDisabled: boolean
  onSide: (side: Side | null) => void
  onHome: () => void
}) {
  const shown = (Object.keys(MAIN) as (keyof typeof MAIN)[]).filter((s) => !viewing || s === 'slides' || s === 'comments')
  return (
    <nav className="rail" aria-label="Hovedmenu">
      <button className="home" onClick={onHome} disabled={homeDisabled} title="Startside" aria-label="Startside"><img src={logo} alt="" width={34} height={34} /></button>
      {shown.map((s) => (
        <button key={s} data-side={s} aria-pressed={side === s || (s === 'insert' && isInsert(side))} onClick={() => onSide(side === s ? null : s)}>
          <span><Icon name={SIDES[s].icon} size={21} />{s === 'comments' && comments > 0 && <b>{comments}</b>}{s === 'ai' && ai && <b className="on" aria-label="slået til" />}</span>
          {SIDES[s].name}
        </button>
      ))}
    </nav>
  )
}
