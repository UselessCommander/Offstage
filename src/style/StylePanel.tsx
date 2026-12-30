import { useMemo, useState } from 'react'
import { Icon, Tool } from '../ui/Icon'
import type { Deck } from '../deck'
import { colorsIn, fontsIn, GOOGLE, mapping, recolor, refont, roles, similar, type Theme, THEMES } from './theme'

const LOCAL = ['system-ui', 'Arial', 'Avenir Next', 'Georgia', 'Helvetica Neue', 'Times New Roman']
const read = (): Theme[] => {
  try {
    const list = JSON.parse(localStorage.getItem('styles') ?? '[]') as Theme[]
    return Array.isArray(list) ? list.filter((t) => t?.name && t.paper && t.ink && t.accents?.length) : []
  } catch { return [] }
}

type Props = { deck: Deck; paper: string | undefined; onChange: (edit: (deck: Deck) => Deck, key?: string) => void }

/** Farver og skrifttyper for hele præsentationen på ét sted. */
export function StylePanel({ deck, paper, onChange }: Props) {
  const [own, setOwn] = useState(read)
  const [name, setName] = useState('')
  const used = useMemo(() => colorsIn(deck), [deck])
  const fonts = useMemo(() => fontsIn(deck), [deck])
  const now = useMemo(() => roles(used, paper), [used, paper])
  const hasFiles = Object.values(deck.sources).some((s) => /<link[^>]*stylesheet[^>]*href="(?!https?:)/i.test(s.head))

  const save = (list: Theme[]) => {
    setOwn(list)
    try { localStorage.setItem('styles', JSON.stringify(list)) } catch { /* Så huskes den kun nu. */ }
  }
  const apply = (theme: Theme) => onChange((d) => {
    let next = recolor(d, mapping(now, theme))
    const [body, heading] = fontsIn(d)
    if (theme.body && body && body.name !== theme.body) next = refont(next, body.name, theme.body)
    if (theme.heading && heading && heading.name !== theme.heading) next = refont(next, heading.name, theme.heading)
    return next
  })
  const card = (theme: Theme, remove?: () => void) => (
    <li key={theme.name}>
      <button className="theme" aria-pressed={similar(theme, now)} style={{ background: theme.paper, color: theme.ink }} onClick={() => apply(theme)}>
        <span>{theme.name}</span>
        <span className="dots">{theme.accents.map((a) => <i key={a} style={{ background: a }} />)}</span>
      </button>
      {remove && <Tool icon="trash" label={`Slet stilen ${theme.name}`} onClick={remove} />}
    </li>
  )

  return (
    <div className="design">
      <section>
        <h3>Farver i præsentationen</h3>
        <div className="used">
          {used.slice(0, 15).map((u, i) => (
            // Nøglen er pladsen, så vælgeren bliver åben, mens farven skifter.
            <label key={i} title={`${u.hex}, bruges ${u.count} ${u.count === 1 ? 'gang' : 'gange'}`}>
              <input type="color" aria-label={`Skift ${u.hex}`} value={u.hex} onChange={(e) => onChange((d) => recolor(d, (hex) => (hex === u.hex ? e.target.value : hex)), `farve-${i}`)} />
            </label>
          ))}
        </div>
        <p className="muted">Klik på en farve for at skifte den på alle slides.</p>
        {hasFiles && <p className="muted">Noget af stilen ligger i en CSS-fil, som ikke bliver ændret her.</p>}
      </section>
      <section>
        <h3>Skrifttyper</h3>
        {fonts.slice(0, 4).map((f) => (
          <select key={f.name} aria-label={`Skift ${f.name}`} value={f.name} onChange={(e) => onChange((d) => refont(d, f.name, e.target.value))}>
            {![...LOCAL, ...GOOGLE].includes(f.name) && <option>{f.name}</option>}
            <optgroup label="Fra Google">{GOOGLE.map((g) => <option key={g}>{g}</option>)}</optgroup>
            <optgroup label="På computeren">{LOCAL.map((g) => <option key={g} value={g}>{g === 'system-ui' ? 'Systemets skrift' : g}</option>)}</optgroup>
          </select>
        ))}
        {!fonts.length && <p className="muted">Præsentationen bruger computerens egen skrift.</p>}
      </section>
      <section>
        <h3>Dine stilarter</h3>
        {own.length > 0 && <ul className="themes">{own.map((t) => card(t, () => save(own.filter((o) => o !== t))))}</ul>}
        <form className="save-style" onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim() || !now.accents.length) return
          save([...own.filter((o) => o.name !== name.trim()), { ...now, name: name.trim(), body: fonts[0]?.name, heading: fonts[1]?.name }])
          setName('')
        }}>
          <input aria-label="Navn på stilen" placeholder="Fx firmaets navn" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={!name.trim() || !now.accents.length}><Icon name="save" />Gem</button>
        </form>
        <p className="muted">Gemmer farver og skrifttyper herfra, så du kan bruge dem på andre præsentationer.</p>
      </section>
      <section>
        <h3>Færdige farver</h3>
        <ul className="themes">{THEMES.map((t) => card(t))}</ul>
      </section>
    </div>
  )
}
