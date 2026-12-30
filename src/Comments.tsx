import { useEffect, useRef, useState } from 'react'
import { Icon, Tool } from './ui/Icon'
import type { Comment, Deck, Slide } from './deck'

type Props = {
  deck: Deck
  slide: Slide
  /** Er noget valgt på slidet, hører en ny kommentar til det. */
  onElement: boolean
  name: string
  setName: (name: string) => void
  /** Tråden, der er klikket på på slidet. */
  chosen: string
  readOnly: boolean
  onChoose: (id: string) => void
  onAdd: (text: string, to?: string) => void
  onChange: (edit: (comments: Comment[]) => Comment[]) => void
  onSlide: (id: string) => void
}

const when = (at: number) => {
  const date = new Date(at)
  const time = date.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })} ${time}`
}
export const openThreads = (slide: Slide) => (slide.comments ?? []).filter((c) => !c.to && !c.done)

export function Comments({ deck, slide, onElement, name, setName, chosen, readOnly, onChoose, onAdd, onChange, onSlide }: Props) {
  const [solved, setSolved] = useState(false)
  const all = slide.comments ?? []
  const threads = all.filter((c) => !c.to && (solved || !c.done))
  const numbers = new Map(openThreads(slide).map((c, i) => [c.id, i + 1]))
  const elsewhere = deck.slides.flatMap((s, i) => (s.id !== slide.id && openThreads(s).length ? [{ id: s.id, number: i + 1, count: openThreads(s).length }] : []))
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => list.current?.querySelector('[data-chosen=true]')?.scrollIntoView({ block: 'nearest' }), [chosen])

  return (
    <div className="design comments" ref={list}>
      {!readOnly && (
        <section>
          <h3>{onElement ? 'Kommentér det valgte' : 'Kommentér slidet'}</h3>
          {!name.trim() && <input className="author" aria-label="Dit navn" placeholder="Dit navn" maxLength={30} defaultValue="" onBlur={(e) => setName(e.target.value)} />}
          <Write key={slide.id} label="Kommentér" onSend={(text) => onAdd(text)} />
        </section>
      )}
      {threads.map((c) => (
        <section key={c.id} data-chosen={c.id === chosen} data-done={!!c.done} onClick={() => onChoose(c.id)}>
          {[c, ...all.filter((r) => r.to === c.id)].map((m, i) => (
            <div key={m.id} className="said">
              <p>{!i && !c.done && <b className="pin">{numbers.get(c.id)}</b>}<strong>{m.author || 'Gæst'}</strong> <span className="muted">{when(m.at)}</span></p>
              <p className="text">{m.text}</p>
            </div>
          ))}
          {!readOnly && c.id === chosen && !c.done && <Write label="Svar" onSend={(text) => onAdd(text, c.id)} />}
          {!readOnly && (
            <div className="actions">
              <button onClick={() => onChange((l) => l.map((m) => (m.id === c.id ? { ...m, done: !c.done || undefined } : m)))}><Icon name={c.done ? 'undo' : 'check'} />{c.done ? 'Åbn igen' : 'Løst'}</button>
              {c.id === chosen && <Tool icon="trash" label="Slet kommentaren" onClick={() => onChange((l) => l.filter((m) => m.id !== c.id && m.to !== c.id))} />}
            </div>
          )}
        </section>
      ))}
      {!threads.length && <p className="muted">Ingen åbne kommentarer på det her slide.</p>}
      {all.some((c) => !c.to && c.done) && <label className="check"><input type="checkbox" checked={solved} onChange={(e) => setSolved(e.target.checked)} />Vis dem, der er løst</label>}
      {elsewhere.length > 0 && (
        <section>
          <h3>På andre slides</h3>
          {elsewhere.map((s) => <button key={s.id} className="quiet go" onClick={() => onSlide(s.id)}>Slide {s.number} <span className="muted">{s.count}</span></button>)}
        </section>
      )}
    </div>
  )
}

function Write({ label, onSend }: { label: string; onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  const send = () => {
    if (!text.trim()) return
    onSend(text.trim())
    setText('')
  }
  return (
    <>
      <textarea rows={3} aria-label={label} placeholder={label === 'Svar' ? 'Skriv et svar' : 'Skriv en kommentar'} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); send() } }} />
      {text.trim() && <button onClick={send}><Icon name="comment" />{label}</button>}
    </>
  )
}
