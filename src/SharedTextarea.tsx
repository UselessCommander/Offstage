import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { textChange } from '../src-tauri/src/align.js'
import { spellWords } from '../src-tauri/src/words.js'
import { checkWords, onLearned, useSpellItems } from './spelling'
import { ContextMenu } from './ui/Menu'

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

  const checking = !code && !!spellCheck
  const behind = useRef<HTMLDivElement>(null)
  /** Stavefejlene og den tekst, de blev fundet i. */
  const [wrong, setWrong] = useState<{ text: string; spots: { at: number; word: string }[] }>({ text: '', spots: [] })
  const [menu, setMenu] = useState<{ x: number; y: number; at: number; word: string } | null>(null)
  const [learned, setLearned] = useState(0)
  useEffect(() => onLearned(() => setLearned((n) => n + 1)), [])
  useEffect(() => {
    if (!checking) return
    let gone = false
    const timer = setTimeout(async () => {
      const words = spellWords(value)
      const bad = new Set(await checkWords(words.map((w) => w.word)).catch(() => []))
      if (!gone) setWrong({ text: value, spots: words.filter((w) => bad.has(w.word)) })
    }, 500)
    return () => { gone = true; clearTimeout(timer) }
  }, [value, checking, learned])

  // Mens der bliver skrevet, står stregerne ved de ord, der ikke er ændret.
  const change = value === wrong.text ? null : textChange(wrong.text, value)
  const spots = !checking ? [] : wrong.spots.flatMap((s) => {
    const at = change && s.at >= change.at + change.remove ? s.at + change.insert.length - change.remove : s.at
    return value.startsWith(s.word, at) ? [{ ...s, at }] : []
  })
  const follow = () => {
    if (!behind.current) return
    // En rullebjælke gør linjerne kortere.
    behind.current.style.width = `${field.current!.clientWidth}px`
    behind.current.scrollTop = field.current!.scrollTop
  }
  useLayoutEffect(follow)

  const fix = (to: string) => {
    const el = field.current!
    if (!menu || !el.value.startsWith(menu.word, menu.at)) return
    const next = el.value.slice(0, menu.at) + to + el.value.slice(menu.at + menu.word.length)
    last.current = { value: next, start: menu.at + to.length, end: menu.at + to.length }
    onChange(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(menu.at + to.length, menu.at + to.length) })
  }
  const items = useSpellItems(menu?.word ?? '', fix, () => {})

  const area = (
    <textarea
      id={id}
      aria-label={label}
      className={code ? 'code' : undefined}
      // Offstage har sin egen stavekontrol
      spellCheck={false}
      readOnly={readOnly}
      ref={field}
      value={value}
      placeholder={placeholder}
      onSelect={remember}
      onScroll={follow}
      onContextMenu={(e) => {
        const at = [...(behind.current?.querySelectorAll('u') ?? [])].findIndex((u) => [...u.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom))
        if (at < 0 || readOnly) return
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, ...spots[at] })
      }}
      onChange={(e) => {
        remember()
        onChange(e.target.value)
      }}
    />
  )
  if (code) return area
  const parts = spots.map((s, i) => [value.slice(i ? spots[i - 1].at + spots[i - 1].word.length : 0, s.at), <u key={s.at}>{s.word}</u>])
  const end = spots.at(-1)
  return (
    <div className="spelled">
      {area}
      <div ref={behind} aria-hidden="true">{parts}{value.slice(end ? end.at + end.word.length : 0)}{'\n'}</div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
    </div>
  )
}
