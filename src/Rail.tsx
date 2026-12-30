import logo from './logo.svg'
import { Icon, type IconName } from './ui/Icon'

export type Side = 'slides' | 'text' | 'elements' | 'media' | 'data' | 'code' | 'style' | 'layers' | 'comments' | 'ai'
export const SIDES: Record<Side, { name: string; icon: IconName }> = {
  slides: { name: 'Slides', icon: 'slides' },
  text: { name: 'Tekst', icon: 'type' },
  elements: { name: 'Elementer', icon: 'shapes' },
  media: { name: 'Medier', icon: 'image' },
  data: { name: 'Data', icon: 'chart' },
  code: { name: 'Kode', icon: 'code' },
  style: { name: 'Stil', icon: 'palette' },
  layers: { name: 'Lag', icon: 'layers' },
  comments: { name: 'Kommentarer', icon: 'comment' },
  ai: { name: 'AI', icon: 'ai' },
}

/** Hovedmenuen. Et klik på det, der allerede er åbent, folder panelet ind. */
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
  const shown = (Object.keys(SIDES) as Side[]).filter((s) => !viewing || s === 'slides' || s === 'comments')
  return (
    <nav className="rail" aria-label="Hovedmenu">
      <button className="home" onClick={onHome} disabled={homeDisabled} title="Startside" aria-label="Startside"><img src={logo} alt="" width={34} height={34} /></button>
      {shown.map((s) => (
        <button key={s} data-side={s} aria-pressed={side === s} onClick={() => onSide(side === s ? null : s)}>
          <span><Icon name={SIDES[s].icon} size={21} />{s === 'comments' && comments > 0 && <b>{comments}</b>}{s === 'ai' && ai && <b className="on" aria-label="slået til" />}</span>
          {SIDES[s].name}
        </button>
      ))}
    </nav>
  )
}
