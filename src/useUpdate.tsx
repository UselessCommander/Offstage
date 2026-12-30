import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useCallback, useEffect, useState } from 'react'
import { Icon } from './ui/Icon'
import { Dialog } from './Dialog'

export type Update = { version: string; notes: string; megabytes: number }
const OFF = 'updatesOff'
const isOff = () => { try { return localStorage.getItem(OFF) === '1' } catch { return false } }

/** Spørger GitHub én gang, når appen åbner, medmindre det er slået fra. */
export function useUpdate() {
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<Update | null>(null)
  const [status, setStatus] = useState('')
  const [automatic, setAutomatic] = useState(!isOff())

  const check = useCallback(async (asked: boolean) => {
    if (asked) setStatus('Søger …')
    try {
      const found = await invoke<Update | null>('update_check')
      setUpdate(found)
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
  return { version, update, status, automatic, check, toggle }
}

export function UpdateDialog({ update, current, prepare, onClose }: {
  update: Update
  current: string
  /** Gemmer arbejdet, før appen lukker. */
  prepare: () => Promise<unknown>
  onClose: () => void
}) {
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const listening = listen<number>('update-progress', (e) => setPercent(e.payload))
    return () => void listening.then((off) => off())
  }, [])
  const install = async () => {
    setError('')
    setPercent(0)
    try {
      await prepare()
      await invoke('update_install')
    } catch (e) {
      setError(String(e))
      setPercent(null)
    }
  }
  return (
    <Dialog title={`Offstage ${update.version} er klar`} onClose={percent === null ? onClose : () => {}}>
      <p className="muted">Du har {current}.</p>
      {update.notes.trim() && <div className="notes-new">{update.notes.trim()}</div>}
      {percent === null ? (
        <>
          <p>Offstage gemmer dit arbejde, henter {update.megabytes} MB og lukker. Så åbner installationsguiden.</p>
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" onClick={install}><Icon name="download" />Opdatér nu</button>
            <button onClick={onClose}>Senere</button>
          </div>
        </>
      ) : (
        <>
          <progress max={100} value={percent} />
          <p className="muted">Henter … {percent} %</p>
        </>
      )}
    </Dialog>
  )
}
