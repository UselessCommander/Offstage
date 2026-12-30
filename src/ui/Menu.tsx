import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Icon, type IconName, shortcut } from './Icon'

export type Item = { icon: IconName; label: string; keys?: string; disabled?: boolean; run: () => void } | 'line'
type Props = { label: string; className?: string; align?: 'left' | 'right'; items: Item[]; children: ReactNode; disabled?: boolean }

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
          {items.map((item, i) => item === 'line' ? <hr key={i} /> : (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} onClick={() => { setOpen(false); item.run() }}>
              <Icon name={item.icon} /><span>{item.label}</span>{item.keys && <kbd>{shortcut(item.keys)}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
