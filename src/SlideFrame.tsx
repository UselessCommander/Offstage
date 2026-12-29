import { useEffect, useRef, useState } from 'react'

type Props = {
  url: string
  title: string
  /** Statisk miniature: ingen scripts og ingen klik. */
  still?: boolean
  hidden?: boolean
}

/** Viser et slide på 1920×1080, skaleret ned til den plads, der er. */
export function SlideFrame({ url, title, still, hidden }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [scale, setScale] = useState(0)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setScale(Math.min(width / 1920, height / 1080))
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  const wasHidden = useRef(hidden)
  useEffect(() => {
    if (wasHidden.current && !hidden) frame.current?.contentWindow?.postMessage({ offstage: 'show' }, '*')
    wasHidden.current = hidden
  }, [hidden])

  return (
    <div className="frame" ref={box} style={{ visibility: hidden ? 'hidden' : undefined }}>
      <iframe
        ref={frame}
        src={url}
        title={title}
        // Aldrig allow-same-origin: så kunne et slide nå appen.
        // I miniaturer kører kun appens eget lille script, styret af en CSP.
        sandbox="allow-scripts"
        tabIndex={still ? -1 : undefined}
        style={{
          transform: `translate(-50%, -50%) scale(${scale})`,
          pointerEvents: still ? 'none' : undefined,
        }}
      />
    </div>
  )
}
