import { useState } from 'react'
import type { Code } from '../deck'
import { Icon } from '../ui/Icon'
import { type Item, Menu } from '../ui/Menu'
import { Tiny } from './CodeDialog'
import { BLANK, type CodeSize, EFFECTS_READY, effectPreview, EXAMPLES } from './examples'
import type { NewSnippet, Snippets } from './useSnippets'

const READY: NewSnippet[] = [
  ...EXAMPLES.map(({ name, html, css, js, width, height }) => ({ name, kind: 'element' as const, code: { html, css, js }, width, height })),
  ...EFFECTS_READY.map(({ name, code }) => ({ name, kind: 'effect' as const, code, width: 480, height: 200 })),
]
let last: NewSnippet['kind'] = 'element'

/** Biblioteket: kodeelementer og effekter, dine egne og dem, der følger med. */
export function CodePanel({ snippets, host, vars, canApply, onInsert, onApply }: {
  snippets: Snippets
  host: string
  vars: string
  /** Er der valgt ét element, som en effekt kan lægges på? */
  canApply: boolean
  onInsert: (code: Code & CodeSize, open: boolean) => void
  onApply: (code: Code) => void
}) {
  const [kind, setKind] = useState(last)
  const [query, setQuery] = useState('')
  const [asking, setAsking] = useState('')
  const show = (next: typeof kind) => { last = next; setKind(next) }
  const fits = (s: NewSnippet) => s.kind === kind && s.name.toLowerCase().includes(query.trim().toLowerCase())
  const own = snippets.list.filter(fits)
  const ready = READY.filter(fits)
  const use = (s: NewSnippet) => (s.kind === 'effect' ? onApply({ ...s.code }) : onInsert({ ...s.code, width: s.width, height: s.height }, false))
  const card = (s: NewSnippet, key: string, id?: string) => (
    <li key={key}>
      <button className="snip" disabled={s.kind === 'effect' && !canApply} title={s.kind === 'effect' ? 'Læg effekten på det valgte' : 'Sæt ind på slidet'} onClick={() => use(s)}>
        <Tiny code={s.kind === 'effect' ? effectPreview(s.code) : s.code} host={host} vars={vars} size={{ w: s.width, h: s.height }} />
        <span>{s.name}</span>
      </button>
      {id && (asking === id ? (
        <span className="sure">Slet?<button onClick={() => { setAsking(''); void snippets.remove(id) }}>Ja</button><button onClick={() => setAsking('')}>Nej</button></span>
      ) : (
        <Menu label={`Mere om ${s.name}`} className="tool" align="right" items={[
          { icon: 'download', label: 'Eksportér', run: () => void snippets.exportFile([s]) },
          { icon: 'trash', label: 'Slet', run: () => setAsking(id) },
        ]}><Icon name="more" /></Menu>
      ))}
    </li>
  )
  const more: Item[] = [
    { icon: 'upload', label: 'Importér fra fil', run: () => void snippets.importFile() },
    { icon: 'download', label: 'Eksportér alle mine', disabled: !snippets.list.length, run: () => void snippets.exportFile(snippets.list) },
  ]
  return (
    <div className="pad snippets">
      <div className="big-actions">
        <button onClick={() => onInsert(BLANK, true)}><Icon name="code" size={24} /><span><strong>Nyt kodeelement</strong>Skriv selv, eller sæt kode ind fra en AI</span></button>
      </div>
      <div className="snippet-find">
        <input placeholder="Søg i snippets" aria-label="Søg i snippets" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Menu label="Importér og eksportér" className="tool" align="right" items={more}><Icon name="more" /></Menu>
      </div>
      <div className="segment wide">
        <button aria-pressed={kind === 'element'} onClick={() => show('element')}>Elementer</button>
        <button aria-pressed={kind === 'effect'} onClick={() => show('effect')}>Effekter</button>
      </div>
      {kind === 'effect' && !canApply && <p className="muted">Vælg først det på slidet, som effekten skal lægges på.</p>}
      {own.length > 0 && <><h3>Mine</h3><ul>{own.map((s) => card(s, s.id, s.id))}</ul></>}
      {ready.length > 0 && <><h3>Følger med</h3><ul>{ready.map((s) => card(s, s.name))}</ul></>}
      {!own.length && !ready.length && <p className="muted">Der er ingen snippets, der passer.</p>}
      {!own.length && !query && <p className="muted">{kind === 'element' ? 'Dobbeltklik på et kodeelement, og vælg Gem som snippet, så ligger det her næste gang.' : 'Gem din egen fra fanen Kode i højre side.'}</p>}
    </div>
  )
}
