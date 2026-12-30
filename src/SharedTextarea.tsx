import { useLayoutEffect, useRef } from 'react'
import { textChange } from '../src-tauri/src/align.js'

type Props = { id?: string; value: string; placeholder?: string; readOnly?: boolean; label?: string; code?: boolean; spellCheck?: boolean; onChange: (value: string) => void }

/** Et tekstfelt, hvor markøren bliver stående, når en anden retter i teksten imens. */
export function SharedTextarea({ id, value, placeholder, readOnly, label, code, spellCheck, onChange }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  const last = useRef({ value, start: 0, end: 0 })
  const remember = () => {
    const el = field.current!
    last.current = { value: el.value, start: el.selectionStart, end: el.selectionEnd }
  }

  useLayoutEffect(() => {
    const el = field.current!
    const before = last.current
    if (value === before.value) return
    if (document.activeElement === el) {
      const { at, remove, insert } = textChange(before.value, value)
      const shift = (n: number) => (n <= at ? n : Math.max(at, n - remove) + insert.length)
      el.setSelectionRange(shift(before.start), shift(before.end))
    }
    remember()
  }, [value])

  return (
    <textarea
      id={id}
      aria-label={label}
      className={code ? 'code' : undefined}
      spellCheck={code ? false : spellCheck}
      readOnly={readOnly}
      ref={field}
      value={value}
      placeholder={placeholder}
      onSelect={remember}
      onChange={(e) => {
        remember()
        onChange(e.target.value)
      }}
    />
  )
}
