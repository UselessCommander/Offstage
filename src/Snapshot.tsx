import { emitTo, listen } from '@tauri-apps/api/event'
import { useEffect, useLayoutEffect, useState } from 'react'
import { SlideFrame } from './SlideFrame'

/** Så lang tid får animationer og scripts til at blive færdige. */
const SETTLE = 1300
/** Kode får lidt mere, så en tæller kan nå op. */
const CODE = 2200

/** Vinduet uden for skærmen, som billeder tages af. */
export function Snapshot() {
  const [{ url, split, code }, setShown] = useState({ url: '', split: false, code: false })

  useEffect(() => {
    const listening = listen<{ url: string; split: boolean; code: boolean }>('snapshot-show', (e) => setShown(e.payload))
    void listening.then(() => emitTo('main', 'snapshot-open'))
    return () => void listening.then((off) => off())
  }, [])

  // Før siden når at blive indlæst. Med useEffect kan et hurtigt slide komme først.
  useLayoutEffect(() => {
    if (!url) return
    const receive = (e: MessageEvent) => {
      if (e.data?.offstage === 'measured' && Array.isArray(e.data.problems)) {
        void emitTo('main', 'snapshot-ready', { problems: e.data.problems.map(String), layout: e.data.layout ?? { texts: [], links: [] }, boxes: e.data.boxes ?? [] })
      }
    }
    addEventListener('message', receive)
    const frame = document.querySelector('iframe')!
    let timer = 0
    const loaded = () => {
      timer = window.setTimeout(() => frame.contentWindow?.postMessage({ offstage: 'measure', split }, '*'), code ? CODE : SETTLE)
    }
    frame.addEventListener('load', loaded)
    return () => {
      removeEventListener('message', receive)
      frame.removeEventListener('load', loaded)
      clearTimeout(timer)
    }
  }, [url, split, code])

  return url ? <SlideFrame key={url} url={url} title="Forhåndsvisning" sound="none" /> : null
}
