import { type ReactNode, useEffect, useRef } from 'react'
import { Tool } from './ui/Icon'

export function Dialog({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    const first = dialog.querySelector<HTMLElement>('input.name, textarea, .primary')
    first?.focus()
    if (first instanceof HTMLInputElement) first.select()
  }, [])
  return (
    <dialog ref={ref} className={className} onCancel={(e) => { e.preventDefault(); onClose() }} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Tool icon="close" label="Luk" onClick={onClose} />
      </header>
      {children}
    </dialog>
  )
}
