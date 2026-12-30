import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useCallback, useEffect, useState } from 'react'
import { Icon } from './ui/Icon'
import { Dialog } from './Dialog'

export type Update = { version: string; notes: string; megabytes: number }
/** Det sted, man var, da appen genstartede. */
export type Place = { path: string | null; slide: string; editing: boolean }
export type Resumed = Place & { version: string; updated: boolean }
const OFF = 'updatesOff'
const isOff = () => { try { return localStorage.getItem(OFF) === '1' } catch { return false } }

/** Spørger GitHub én gang, når appen åbner, medmindre det er slået fra. */
export function useUpdate() {
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<Update | null>(null)
  const [status, setStatus] = useState('')
  const [automatic, setAutomatic] = useState(!isOff())
  /** Hentet i baggrunden, så der kun mangler en genstart. */
  const [ready, setReady] = useState(false)

  const check = useCallback(async (asked: boolean) => {
    if (asked) setStatus('Søger …')
    try {
      const found = await invoke<Update | null>('update_check')
      setUpdate(found)
      setReady(false)
      if (found && !isOff()) void invoke('update_fetch').then(() => setReady(true), () => { /* hentes så, når der bliver trykket */ })
      setStatus(asked && !found ? 'Du har den nyeste version' : '')
      return found
    } catch (e) {
      // Uden internet skal appen ikke klage af sig selv.
      setStatus(asked ? String(e) : '')
      return null
    }
  }, [])
  useEffect(() => {
    void getVersion().then(setVersion)
    if (!isOff()) void check(false)
  }, [check])
  const toggle = () => {
    try { localStorage.setItem(OFF, automatic ? '1' : '') } catch { /* gælder så kun nu */ }
    setAutomatic(!automatic)
  }
  return { version, update, ready, status, automatic, check, toggle }
}

/** Punkter og fed skrift fra NYHEDER.md. */
const lines = (notes: string) => notes.trim().split('\n').filter((l) => l.trim()).map((line, i) => (
  <p key={i} data-point={line.startsWith('- ') || undefined}>
    {line.replace(/^- /, '').split(/\*\*(.+?)\*\*/g).map((part, k) => (k % 2 ? <strong key={k}>{part}</strong> : part))}
  </p>
))

export function UpdateDialog({ update, current, ready, prepare, onClose }: {
  update: Update
  ready: boolean
  current: string
  /** Gemmer arbejdet, før appen genstarter, og fortæller, hvor den skal åbne igen. */
  prepare: () => Promise<Place>
  onClose: () => void
}) {
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [step, setStep] = useState('')
  /** Det plejer at tage få sekunder. Trækker det ud, skal der være en anden vej. */
  const [slow, setSlow] = useState(false)
  const swapping = percent === 100
  useEffect(() => {
    if (!swapping) return
    const timer = setTimeout(() => setSlow(true), 20_000)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [swapping])
  useEffect(() => {
    const listening = listen<string>('update-step', (e) => setStep(e.payload))
    return () => void listening.then((off) => off())
  }, [])
  useEffect(() => {
    const listening = listen<number>('update-progress', (e) => setPercent(e.payload))
    return () => void listening.then((off) => off())
  }, [])
  const install = async () => {
    setError('')
    setPercent(ready ? 100 : 0)
    try {
      await invoke('update_install', { place: await prepare() })
    } catch (e) {
      setError(String(e))
      setPercent(null)
    }
  }
  return (
    <Dialog title={`Offstage ${update.version} er klar`} onClose={percent === null ? onClose : () => {}}>
      <p className="muted">Du har {current}.</p>
      {update.notes.trim() && <div className="notes-new">{lines(update.notes)}</div>}
      {percent === null ? (
        <>
          <p>{ready ? 'Den er hentet.' : `Der bliver hentet ${update.megabytes} MB.`} Offstage gemmer dit arbejde, genstarter og åbner samme sted igen.</p>
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" onClick={install}><Icon name="refresh" />Opdatér og genstart</button>
            <button onClick={onClose}>Senere</button>
          </div>
        </>
      ) : (
        <>
          <progress max={100} value={percent < 100 ? percent : undefined} />
          <p className="muted">{percent < 100 ? `Henter … ${percent} %` : `${step || 'Skifter til den nye version'} …`}</p>
          {slow && (
            <>
              <p>Det tager længere tid, end det plejer. Spørger Mac'en om noget i et andet vindue, så svar der. Du kan også bruge installationsguiden. Dit arbejde er gemt.</p>
              <div className="row"><button onClick={() => void invoke('update_guide').catch((e) => { setError(String(e)); setPercent(null) })}><Icon name="download" />Brug installationsguiden</button></div>
            </>
          )}
        </>
      )}
    </Dialog>
  )
}
