import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { type Deck, previewUrl } from './deck'
import { Dialog } from './Dialog'
import { Icon } from './ui/Icon'
import { LazyFrame } from './LazyFrame'

type Entry = { at: number; id: string; slides: [string, string, number | null][] }
type Props = { path: string | null; sync: () => Promise<unknown>; onRestore: (deck: Deck, when: string) => void; onClose: () => void }

const day = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000)
  return days === 0 ? 'I dag' : days === 1 ? 'I går' : new Date(at).toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })
}
const time = (at: number) => new Date(at).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })

/** Tidligere udgaver af præsentationen. De ligger kun på den her computer. */
export function HistoryDialog({ path, sync, onRestore, onClose }: Props) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [chosen, setChosen] = useState<Entry | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void sync().then(() => invoke<Entry[]>('history_list', { path })).then((list) => {
      setEntries(list)
      setChosen(list[0] ?? null)
    }).catch((e) => setError(String(e)))
  }, [path, sync])

  return (
    <Dialog title="Tidligere udgaver" onClose={onClose} className="history">
      {error && <p className="alert" role="alert">{error}</p>}
      {entries && !entries.length && <p>Der er ingen endnu. Offstage gemmer en udgave cirka hvert 10. minut, mens du arbejder.</p>}
      {entries && entries.length > 0 && (
        <div className="history-body">
          <ul>
            {entries.map((e, i) => (
              <li key={e.id}>
                {(!i || day(entries[i - 1].at) !== day(e.at)) && <h3>{day(e.at)}</h3>}
                <button className="quiet" aria-pressed={chosen?.id === e.id} onClick={() => setChosen(e)}>{time(e.at)} <span className="muted">{e.slides.length} {e.slides.length === 1 ? 'slide' : 'slides'}</span></button>
              </li>
            ))}
          </ul>
          {chosen && (
            <div className="history-slides">
              {chosen.slides.map((s, i) => <span className="preview" key={`${chosen.id}${s[1]}`}><LazyFrame url={previewUrl('history', chosen.id, s, 0)} title={`Slide ${i + 1}`} /></span>)}
            </div>
          )}
        </div>
      )}
      <div className="row">
        <button className="primary" disabled={!chosen} onClick={() => {
          void invoke<Deck>('history_restore', { path, id: chosen!.id }).then((deck) => onRestore(deck, `${day(chosen!.at).toLowerCase()} kl. ${time(chosen!.at)}`)).catch((e) => setError(String(e)))
        }}><Icon name="history" />Gå tilbage til den her</button>
      </div>
      <p className="muted">Det, du har nu, bliver også gemt, og du kan fortryde. Alt fra det sidste døgn bliver gemt, og derefter én udgave om dagen i en måned.</p>
    </Dialog>
  )
}
