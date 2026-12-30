import { convertFileSrc } from '@tauri-apps/api/core'
import { useEffect } from 'react'
import type { Layer } from './Canvas'
import type { Slide } from './deck'
import type { insertable } from './insert'
import { type Insert, INSERTS } from './Rail'
import { Icon, type IconName } from './ui/Icon'

const TEXTS: { id: keyof typeof insertable; name: string; icon: IconName; size: number; weight?: number }[] = [
  { id: 'heading', name: 'Overskrift', icon: 'h1', size: 25, weight: 600 },
  { id: 'subheading', name: 'Mellemoverskrift', icon: 'h2', size: 19, weight: 600 },
  { id: 'body', name: 'Brødtekst', icon: 'paragraph', size: 15 },
  { id: 'list', name: 'Punktliste', icon: 'list', size: 15 },
  { id: 'numbers', name: 'Nummereret liste', icon: 'numbers', size: 15 },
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

const GROUPS: (Insert | 'file' | 'audio' | 'prototype' | 'footer' | 'comment')[][] = [
  ['text', 'file', 'audio', 'media'],
  ['shapes', 'icons', 'table', 'layouts'],
  ['data', 'prototype', 'code'],
  ['slide', 'footer', 'comment'],
]
/** Alt, der kan sættes ind. Punkter med en pil har flere valg. */
export function InsertPanel({ onOpen, onFile, onAudio, onPrototype, onFooter, onComment }: {
  onOpen: (side: Insert) => void; onFile: () => void; onAudio: () => void; onPrototype: () => void; onFooter: () => void; onComment: () => void
}) {
  const direct = {
    file: { name: 'Billede eller video', icon: 'image', run: onFile },
    audio: { name: 'Lyd', icon: 'audio', run: onAudio },
    footer: { name: 'Slidenumre og bund', icon: 'footer', run: onFooter },
    prototype: { name: 'Prototype eller hjemmeside', icon: 'prototype', run: onPrototype },
    comment: { name: 'Kommentar', icon: 'comment', run: onComment },
  } satisfies Record<string, { name: string; icon: IconName; run: () => void }>
  return (
    <div className="inserts">
      {GROUPS.map((group) => (
        <div key={group[0]}>
          {group.map((id) => id in direct ? (
            <button key={id} onClick={direct[id as keyof typeof direct].run}><Icon name={direct[id as keyof typeof direct].icon} size={20} /><span>{direct[id as keyof typeof direct].name}</span></button>
          ) : (
            <button key={id} data-more onClick={() => onOpen(id as Insert)}><Icon name={INSERTS[id as Insert].icon} size={20} /><span>{INSERTS[id as Insert].name}</span><Icon name="right" size={16} /></button>
          ))}
        </div>
      ))}
    </div>
  )
}

const LAYER: Record<Layer['kind'], IconName> = { text: 'type', image: 'image', video: 'video', svg: 'shapes', box: 'slide', audio: 'audio', prototype: 'prototype', chart: 'chart', table: 'table', code: 'code', mixed: 'layers' }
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
export function MediaPanel({ slides, source, onInsert }: { slides: Slide[]; source: string; onInsert: (path: string) => void }) {
  const used = [...new Set(slides.filter((s) => s.source === source).flatMap((s) => [...s.html.matchAll(/<img[^>]*\ssrc="([^":]+\.(?:png|jpe?g|gif|webp|avif|svg))"/gi)].map((m) => m[1].replace(/&amp;/g, '&'))))]
  if (!used.length) return <p className="pad muted">Når du har sat billeder ind, ligger de her, så du kan bruge dem igen på andre slides.</p>
  return (
    <div className="pad">
      <div className="pictures">
        {used.slice(0, 60).map((path) => (
          <button key={path} aria-label="Sæt billedet ind igen" title="Sæt ind igen" onClick={() => onInsert(path)}><img src={new URL(path, `${origin}s/${source}/r/r/r/r/`).href} alt="" loading="lazy" /></button>
        ))}
      </div>
    </div>
  )
}
