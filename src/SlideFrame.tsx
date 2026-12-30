import { useEffect, useRef, useState } from 'react'
import { heightFor, widthOf } from './deck'

type Props = {
  url: string
  title: string
  /** Statisk miniature: ingen scripts og ingen klik. */
  still?: boolean
  hidden?: boolean
  /** Er det dette slide, der er fremme? Så begynder dets animationer. Uden er det, når det ikke er skjult. */
  current?: boolean
  /** Hvor mange klik der er vist. Kun med en adresse fra stepUrl. */
  step?: number
  /** "off" er din egen skærm, så lyden kun høres ét sted. "none" afspiller slet ikke. */
  sound?: 'on' | 'off' | 'none'
  onReady?: () => void
}

/** Viser et slide i 16:9, skaleret til den plads, der er. */
export function SlideFrame({ url, title, still, hidden, current = !hidden, step, sound = 'on', onReady }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [space, setSpace] = useState(0)
  const width = widthOf(url)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSpace(Math.min(width, (height * 16) / 9))
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  /** Tæller, hvor mange gange siden er indlæst. Et importeret oplæg kan begynde forfra. */
  const [ready, setReady] = useState(0)
  const shown = useRef(step)
  useEffect(() => {
    if (step === undefined || !ready) return
    // Kun det, der lige er klikket frem, bevæger sig.
    const animate = !hidden && shown.current !== undefined && step === shown.current + 1
    shown.current = step
    frame.current?.contentWindow?.postMessage({ offstage: 'step', step, animate }, '*')
  }, [step, ready, hidden])

  // Efter klikkene, så det, der lige er kommet frem, ikke begynder forfra.
  useEffect(() => {
    if (ready && !still) frame.current?.contentWindow?.postMessage({ offstage: current ? 'show' : 'hide', sound }, '*')
  }, [ready, current, still, sound])

  return (
    <div className="frame" ref={box} style={{ visibility: hidden ? 'hidden' : undefined }}>
      <iframe
        ref={frame}
        src={url}
        aria-label={title}
        data-ready={ready > 0}
        onLoad={() => { setReady((n) => n + 1); onReady?.() }}
        // Aldrig allow-same-origin: så kunne et slide nå appen.
        // I miniaturer kører kun appens eget lille script, styret af en CSP.
        sandbox="allow-scripts"
        allow="autoplay"
        tabIndex={still ? -1 : undefined}
        style={{
          width,
          height: heightFor(width),
          transform: `translate(-50%, -50%) scale(${space / width})`,
          pointerEvents: still ? 'none' : undefined,
        }}
      />
    </div>
  )
}
