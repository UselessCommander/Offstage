import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, type IconName, shortcut } from './Icon'

type Action = { icon: IconName; label: string; keys?: string; disabled?: boolean; run: () => void }
export type Item = Action | 'line' | { label: string; body: (close: () => void) => ReactNode } | { label: string; tools: Action[] }
type Props = { label: string; className?: string; align?: 'left' | 'right'; items: Item[]; children: ReactNode; disabled?: boolean }

function Items({ items, close }: { items: Item[]; close: () => void }) {
  const run = (action: Action) => () => { close(); action.run() }
  return items.map((item, i) => item === 'line' ? <hr key={i} /> : 'body' in item ? <div key={item.label} role="group" aria-label={item.label}>{item.body(close)}</div> : 'tools' in item ? (
    <div key={item.label} className="tool-row" role="group" aria-label={item.label}>
      <span>{item.label}</span>
      {item.tools.map((t) => <button key={t.label} type="button" role="menuitem" aria-label={t.label} title={t.keys ? `${t.label} (${shortcut(t.keys)})` : t.label} disabled={t.disabled} onClick={run(t)}><Icon name={t.icon} size={17} /></button>)}
    </div>
  ) : (
    <button key={item.label} type="button" role="menuitem" disabled={item.disabled} onClick={run(item)}>
      <Icon name={item.icon} /><span>{item.label}</span>{item.keys && <kbd>{shortcut(item.keys)}</kbd>}
    </button>
  ))
}

/** Menuen ved musen efter et højreklik. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: Item[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ left: x, top: y })
  const latest = useRef(onClose)
  latest.current = onClose
  // Hele menuen skal kunne ses, også når der bliver klikket nederst til højre.
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!
    setAt({ left: Math.max(6, x + w > innerWidth - 6 ? x - w : x), top: Math.max(6, Math.min(y, innerHeight - h - 6)) })
    box.current!.focus()
  }, [x, y, items.length])
  useEffect(() => {
    const close = () => latest.current()
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => {
      e.stopPropagation()
      const list = [...box.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')]
      const i = list.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus()
      else if (e.key === 'ArrowUp') list[(i <= 0 ? list.length : i) - 1]?.focus()
      else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') return
      e.preventDefault()
    }
    addEventListener('pointerdown', away, true)
    addEventListener('keydown', key, true)
    addEventListener('blur', close)
    addEventListener('resize', close)
    return () => {
      removeEventListener('pointerdown', away, true)
      removeEventListener('keydown', key, true)
      removeEventListener('blur', close)
      removeEventListener('resize', close)
    }
  }, [])
  return (
    <div className="menu context" style={at} ref={box} tabIndex={-1} role="menu" aria-label="Handlinger" onContextMenu={(e) => e.preventDefault()}>
      <Items items={items} close={onClose} />
    </div>
  )
}

export function Menu({ label, className, align = 'left', items, children, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const buttons = () => [...box.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')]
    const close = (focus = false) => {
      setOpen(false)
      if (focus) box.current?.querySelector<HTMLElement>(':scope > button')?.focus()
    }
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => {
      const list = buttons()
      const at = list.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'Escape') close(true)
      else if (e.key === 'ArrowDown') list[(at + 1) % list.length]?.focus()
      else if (e.key === 'ArrowUp') list[(at <= 0 ? list.length : at) - 1]?.focus()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    // Et klik på lærredet ses kun som, at vinduet mister fokus til det.
    const blur = () => close()
    addEventListener('pointerdown', away)
    addEventListener('keydown', key, true)
    addEventListener('blur', blur)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', key, true)
      removeEventListener('blur', blur)
    }
  }, [open])
  return (
    <div className="menu" ref={box}>
      <button type="button" className={className} disabled={disabled} aria-label={label} title={open ? undefined : className?.includes('tool') || className === 'light' ? label : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{children}</button>
      {open && (
        <div role="menu" aria-label={label} data-align={align}>
          <Items items={items} close={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
