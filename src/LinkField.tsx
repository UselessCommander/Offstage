import { useEffect, useRef, useState } from 'react'
import type { Deck } from './deck'
import { Tool } from './ui/Icon'

/** "floweffekt.dk" og "mig@firma.dk" bliver til rigtige adresser. Tom er intet link, og null er noget, der ikke er et link. */
export function toLink(text: string): string | null {
  const t = text.trim()
  if (!t || /^#slide-[\w-]+$/.test(t)) return t
  if (/^mailto:/i.test(t) || (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(t))) return t.replace(/^(mailto:)?/i, 'mailto:')
  const url = /^[a-z][\w+.-]*:/i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t) ? t : `https://${t}`
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : null
  } catch { return null }
}

/** Det første, der står på slidet. */
export const titleOf = (html: string, most = 36) => (new DOMParser().parseFromString(html, 'text/html').querySelector('h1, h2, h3, p')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, most)

/** Et link til en side på nettet eller et andet slide. */
export function LinkField({ value, words, deck, slide, onChange }: { value: string; words: boolean; deck: Deck; slide: string; onChange: (to: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { setDraft(null); setWrong(false) }, [value])
  const inside = value.startsWith('#slide-') ? value.slice(7) : ''
  const commit = () => {
    if (draft === null) return
    const to = toLink(draft)
    setWrong(to === null)
    if (to === null) return
    setDraft(null)
    if (to !== value) onChange(to)
  }
  return (
    <>
      {!inside && (
        <div className="link-field">
          <input id="link-to" ref={input} aria-label="Adresse" placeholder="floweffekt.dk" spellCheck={false} value={draft ?? value.replace(/^mailto:/, '')}
            onFocus={(e) => e.target.select()} onChange={(e) => { setDraft(e.target.value); setWrong(false) }} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') { setDraft(null); setWrong(false) } }} />
          {value && <Tool icon="close" label="Fjern linket" onClick={() => onChange('')} />}
        </div>
      )}
      <select aria-label="Eller gå til et slide" value={inside} onChange={(e) => onChange(e.target.value && `#slide-${e.target.value}`)}>
        <option value="">{inside ? 'Intet link' : 'Eller gå til et slide'}</option>
        {inside && !deck.slides.some((s) => s.id === inside) && <option value={inside}>Et slide, der er slettet</option>}
        {deck.slides.map((s, i) => s.id !== slide && <option key={s.id} value={s.id}>{i + 1}. {titleOf(s.html)}</option>)}
      </select>
      {wrong && <p role="alert">Det ligner ikke en adresse. Prøv fx floweffekt.dk eller navn@firma.dk.</p>}
      <p className="muted">{words ? 'Gælder de ord, du har markeret.' : 'Gælder hele elementet. Markér nogle ord i en tekst for kun at gøre dem til et link.'} Sider på nettet åbner for publikum, og Esc går tilbage.</p>
    </>
  )
}
