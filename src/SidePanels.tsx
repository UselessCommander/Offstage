import { convertFileSrc } from '@tauri-apps/api/core'
import { useEffect } from 'react'
import type { Layer } from './Canvas'
import type { Slide } from './deck'
import type { insertable } from './insert'
import { Icon, type IconName } from './ui/Icon'

const TEXTS: { id: keyof typeof insertable; name: string; icon: IconName; size: number; weight?: number }[] = [
  { id: 'heading', name: 'Overskrift', icon: 'h1', size: 25, weight: 600 },
  { id: 'subheading', name: 'Mellemoverskrift', icon: 'h2', size: 19, weight: 600 },
  { id: 'body', name: 'Brødtekst', icon: 'paragraph', size: 15 },
  { id: 'list', name: 'Punktliste', icon: 'list', size: 15 },
]
export function TextPanel({ onInsert }: { onInsert: (id: keyof typeof insertable) => void }) {
  return (
    <div className="pad">
      <div className="texts">
        {TEXTS.map((t) => (
          <button key={t.id} onClick={() => onInsert(t.id)}><Icon name={t.icon} size={20} /><span style={{ fontSize: t.size, fontWeight: t.weight }}>{t.name}</span></button>
        ))}
      </div>
      <p className="muted">Teksten får slidets egen skrift og farve. Dobbeltklik på den for at skrive.</p>
    </div>
  )
}

const LAYER: Record<Layer['kind'], IconName> = { text: 'type', image: 'image', video: 'video', svg: 'shapes', box: 'slide', prototype: 'prototype', chart: 'chart', table: 'table', code: 'code', mixed: 'layers' }
export function LayersPanel({ layers, onSelect, onMenu }: { layers: Layer[]; onSelect: (path: string, add: boolean) => void; onMenu: (x: number, y: number) => void }) {
  useEffect(() => document.querySelector('.layers [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }), [layers])
  if (!layers.length) return <p className="pad muted">Der er ikke noget på slidet endnu.</p>
  return (
    <ul className="layers">
      {layers.map((l) => (
        <li key={l.path}>
          <button aria-pressed={l.selected} style={{ paddingLeft: 10 + Math.min(l.depth, 8) * 14 }} onClick={(e) => onSelect(l.path, e.shiftKey || e.metaKey)}
            onContextMenu={(e) => { if (!l.selected) onSelect(l.path, false); onMenu(e.clientX, e.clientY) }}>
            <Icon name={LAYER[l.kind]} size={16} /><span>{l.name}</span>{l.coded && <Icon name="code" size={14} />}{l.locked && <Icon name="lock" size={14} />}
          </button>
        </li>
      ))}
    </ul>
  )
}

const origin = convertFileSrc('', 'slide')
/** Billeder, der allerede ligger på slides med samme oprindelse, så de kan bruges igen. */
export function MediaPanel({ slides, source, onPick, onPrototype, onInsert }: {
  slides: Slide[]; source: string; onPick: () => void; onPrototype: () => void; onInsert: (path: string) => void
}) {
  const used = [...new Set(slides.filter((s) => s.source === source).flatMap((s) => [...s.html.matchAll(/<img[^>]*\ssrc="([^":]+\.(?:png|jpe?g|gif|webp|avif|svg))"/gi)].map((m) => m[1].replace(/&amp;/g, '&'))))]
  return (
    <div className="pad">
      <div className="big-actions">
        <button onClick={onPick}><Icon name="image" size={24} /><span><strong>Billede eller video</strong>Vælg en fil, eller træk den ind på slidet</span></button>
        <button onClick={onPrototype}><Icon name="prototype" size={24} /><span><strong>Prototype</strong>Vis en hjemmeside eller Figma live på slidet</span></button>
      </div>
      {used.length > 0 && (
        <>
          <h3>I præsentationen</h3>
          <div className="pictures">
            {used.slice(0, 60).map((path) => (
              <button key={path} aria-label="Sæt billedet ind igen" title="Sæt ind igen" onClick={() => onInsert(path)}><img src={new URL(path, `${origin}s/${source}/r/r/r/r/`).href} alt="" loading="lazy" /></button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
