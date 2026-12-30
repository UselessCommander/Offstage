import { type SlideLayout, SLIDE_LAYOUTS } from '../layouts'

/** Små skitser af de layouts, et nyt slide kan begynde med. */
export function LayoutCards({ onPick, role }: { onPick: (layout: SlideLayout) => void; role?: 'menuitem' }) {
  return (
    <div className="layout-cards">
      {SLIDE_LAYOUTS.map((l) => (
        <button key={l.id} type="button" role={role} onClick={() => onPick(l)}>
          <svg viewBox="0 0 192 108" aria-hidden>
            {l.boxes.map((b, i) => b.kind === 'image'
              ? <g key={i}><rect className="pic" x={b.x / 10} y={b.y / 10} width={b.w / 10} height={(b.h ?? 0) / 10} /><path className="hill" d={`M${b.x / 10 + b.w / 20 - 18} ${(b.y + (b.h ?? 0) / 2) / 10 + 11}l12-17 8 10 6-7 10 14z`} /></g>
              : <rect key={i} className={b.kind === 'p' ? 'words' : 'head'} x={b.x / 10} y={b.y / 10 + 2} rx="1.5" width={Math.min(b.w / 10, b.kind === 'p' ? (b.w / 10) * 0.8 : (b.size ?? 60) * 0.62)} height={Math.max(3, (b.size ?? 40) / 12)} />)}
          </svg>
          <span>{l.name}</span>
        </button>
      ))}
    </div>
  )
}
