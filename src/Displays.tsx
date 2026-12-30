import { invoke } from '@tauri-apps/api/core'
import { Icon } from './ui/Icon'
import { useCallback, useEffect, useState } from 'react'

type Report = {
  topology: 'single' | 'mirrored' | 'inactive' | 'extended'
  was_mirrored: boolean
  displays: { id: string; name: string; width: number; height: number; x: number; y: number; builtin: boolean }[]
}

const meaning = {
  single: 'Én skærm. Tilslut en ekstern skærm for at afprøve skiftet.',
  mirrored: 'Skærmene er dubleret.',
  inactive: 'Der er tilsluttet en ekstra skærm, men den er slået fra.',
  extended: 'Skærmene er udvidet.',
}

/** Afprøver skærmskiftet uden at starte en præsentation. */
export function Displays() {
  const [report, setReport] = useState<Report | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(
    () => invoke<Report>('display_report').then(setReport, (e) => setMessage(String(e))),
    [],
  )
  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, 1500)
    return () => clearInterval(timer)
  }, [refresh])

  const run = async (action: string) => {
    setBusy(true)
    setMessage('')
    await invoke('display_action', { action }).catch((e) => setMessage(String(e)))
    await refresh()
    setBusy(false)
  }

  return (
    <>
      <p>Her kan du afprøve skiftet, før du skal bruge det. Præsentér gør det samme automatisk.</p>
      {report && <p><strong>{meaning[report.topology]}</strong></p>}
      <ul className="displays">
        {report?.displays.map((d) => (
          <li key={d.id}>
            {d.name} <span className="muted">{d.width} × {d.height}</span>
          </li>
        ))}
      </ul>
      {message && <p className="alert" role="alert">{message}</p>}
      <div className="row">
        <button disabled={busy} onClick={() => run('extend')}><Icon name="swap" />Udvid skærme</button>
        <button disabled={busy} onClick={() => run('restore')}><Icon name="undo" />Gendan opsætning</button>
      </div>
    </>
  )
}
