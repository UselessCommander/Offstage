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

/** Svarer noget ikke, skal opdateringen sige det i stedet for at stå stille. */
const within = <T,>(seconds: number, work: Promise<T>, message: string) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(message), seconds * 1000))])

const MAC = navigator.platform.startsWith('Mac')

export function UpdateDialog({ update, current, ready, prepare, onClose }: {
  update: Update
  ready: boolean
  current: string
  /** Gemmer arbejdet, før appen genstarter, og fortæller, hvor den skal åbne igen. */
  prepare: () => Promise<Place>
  onClose: () => void
}) {
  /** Hvor meget der er hentet. Det sker også i baggrunden, før der er trykket. */
  const [percent, setPercent] = useState(0)
  /** Kun sand, når brugeren selv har sat opdateringen i gang. */
  const [started, setStarted] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState('')
  /** Det plejer at tage få sekunder. Trækker det ud, skal der være en anden vej. */
  const [slow, setSlow] = useState(false)
  const swapping = started && percent === 100
  /** Er arbejdet nået at blive gemt? */
  const [kept, setKept] = useState(false)
  const [log, setLog] = useState('')
  const [copied, setCopied] = useState(false)
  const tell = (text?: string) => void invoke<string>('update_log', { text }).then(setLog, () => {})
  const guide = () => void invoke('update_guide').catch((e) => { setError(String(e)); setStarted(false) })
  useEffect(() => {
    if (!swapping) return
    const timer = setTimeout(() => { setSlow(true); tell() }, 20_000)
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
    setKept(false)
    setStep('Gemmer dit arbejde')
    if (ready) setPercent(100)
    setStarted(true)
    try {
      await within(5, invoke('update_begin'), 'Offstage svarer ikke. Luk appen, åbn den igen, og prøv en gang til.')
      const place = await within(20, prepare(), 'Arbejdet blev ikke gemt i tide, så opdateringen er stoppet. Gem det selv, luk Offstage, og åbn den igen.')
      setKept(true)
      setStep('')
      tell('arbejdet er gemt')
      await invoke('update_install', { place })
    } catch (e) {
      setError(String(e))
      setStarted(false)
      tell(`stoppet: ${e}`)
    }
  }
  const details = log && (
    <details>
      <summary>Hvad er der sket?</summary>
      <pre className="update-log">{log}</pre>
      <button onClick={() => void navigator.clipboard.writeText(log).then(() => setCopied(true))}><Icon name={copied ? 'check' : 'duplicate'} />{copied ? 'Kopieret' : 'Kopiér'}</button>
    </details>
  )
  return (
    <Dialog title={`Offstage ${update.version} er klar`} onClose={started ? () => {} : onClose}>
      <p className="muted">Du har {current}.</p>
      {update.notes.trim() && <div className="notes-new">{lines(update.notes)}</div>}
      {!started ? (
        <>
          <p>{ready ? 'Den er hentet.' : percent ? `Den bliver hentet nu (${percent} %).` : `Der bliver hentet ${update.megabytes} MB.`} Offstage gemmer dit arbejde, genstarter og åbner samme sted igen.</p>
          {error && <p role="alert">{error}</p>}
          {error && details}
          <div className="row">
            <button className="primary" onClick={install}><Icon name="refresh" />Opdatér og genstart</button>
            {error && <button onClick={guide}><Icon name="download" />Brug installationsguiden</button>}
            <button onClick={onClose}>Senere</button>
          </div>
        </>
      ) : (
        <>
          <progress max={100} value={percent < 100 ? percent : undefined} />
          <p className="muted">{percent < 100 ? `Henter … ${percent} %` : `${step || 'Skifter til den nye version'} …`}</p>
          {slow && (
            <>
              <p>Det tager længere tid, end det plejer. {MAC ? "Spørger Mac'en om noget i et andet vindue, så svar der." : 'Spørger Windows eller dit antivirusprogram om noget, så svar der.'} {kept && 'Dit arbejde er gemt, og du kan også bruge installationsguiden.'}</p>
              {details}
              {kept && <div className="row"><button onClick={guide}><Icon name="download" />Brug installationsguiden</button></div>}
            </>
          )}
        </>
      )}
    </Dialog>
  )
}
