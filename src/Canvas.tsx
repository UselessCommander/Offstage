import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'

import { type Code, heightFor, widthOf } from './deck'
import type { CanvasChange } from './useDeck'

export type Info = {
  count: number
  /** Hele ting, der kan flyttes. En gruppe tæller som én. */
  units: number
  kind: 'text' | 'image' | 'video' | 'svg' | 'box' | 'prototype' | 'chart' | 'table' | 'code' | 'mixed'
  hasText: boolean
  /** Kan slet ikke ændres. */
  locked: boolean
  /** Positionen er låst, enten alene eller sammen med resten. */
  fixed: boolean
  grouped: boolean
  groupable: boolean
  x: number
  y: number
  w: number
  h: number
  angle: number
  color: string
  fill: string
  gradient: boolean
  stops: { angle: number; from: string; to: string } | null
  /** Et ikon, der følger tekstfarven. */
  tint: boolean
  stroke: number
  font: string
  size: number
  weight: number
  italic: boolean
  underline: boolean
  align: string
  line: number
  spacing: number
  opacity: number
  radius: number
  border: number
  borderColor: string
  shadow: boolean
  fit: string
  /** Link og skærm, når det er en prototype. */
  prototype: { url: string; size: string } | null
  /** Diagrammets tal og udseende som JSON. */
  chart: string | null
  /** Koden, elementet peger på. */
  code: string
  path: string
  /** Klikkets nummer. 0 er altid synlig, og -1 er forskellige numre. */
  step: number
  steps: number
  motion: Motion
  /** Kan delene komme én ad gangen? Tom betyder, at der ingen dele er. */
  parts: '' | 'on' | 'off'
}
/** Bevægelsen, når noget kommer frem, og det, det gør hele tiden. */
export type Motion = { effect: string; from: string; time: number; wait: number; loop: string }
export type Layer = { path: string; name: string; kind: Info['kind']; depth: number; locked: boolean; selected: boolean; coded: boolean }
export type CanvasState = {
  info: Info | null
  layers: Layer[]
  palette: string[]
  editing: boolean
  /** Stien til hvert valgt element. Kun under samarbejde. */
  selection: string[]
  background: { color: string; image: boolean } | null
  paper: string
  /** Alt, der bevæger sig på slidet, i den rækkefølge det sker. */
  motions: (Motion & { path: string; name: string; step: number; clicks: string })[]
  /** Så mange ting ligger ud over margenen. */
  outside: number
  /** Så mange ting er låst på slidet. */
  locks: number
}
export type CanvasKey = { key: string; meta: boolean; ctrl: boolean; shift: boolean; alt: boolean }
export type CanvasApi = {
  send: (type: string, data?: Record<string, unknown>) => void
  focus: () => void
}
export type CodeError = { message: string; line: number }
export type Clip = { html: string; system: boolean }

type Props = {
  ref: Ref<CanvasApi>
  url: string
  html: string
  source: string
  revision: number
  clip: { current: Clip | null }
  /** Giver indhold og udgave under et samarbejde, ellers null. */
  onLoad: (first: boolean) => { html: string; rev: number; seen: number } | null
  onLoaded: (rev: number) => void
  onReady: () => void
  onCursor: (point: { x?: number; y?: number }) => void
  onChange: (change: CanvasChange) => void
  onState: (state: CanvasState) => void
  onKey: (key: CanvasKey) => void
  onFile: (name: string, bytes: ArrayBuffer) => void
  onPaste: (html: string) => void
  /** Kopiér fra menuen. */
  onCopied: (html: string, text: string) => void
  onLook: (styles: Record<string, string>) => void
  /** Højreklik, målt i vinduet. */
  onMenu: (x: number, y: number) => void
  onTable: (rows: string[][]) => void
  onThread: (id: string) => void
  /** Koden til en kopi af et kodeelement. */
  onCodeNew: (id: string, code: Code) => void
  onOpenCode: (id: string) => void
  onCodeErrors: (errors: Record<string, CodeError>) => void
  onFailed: (message: string) => void
}

/** Slidet i redigeringstilstand. Selve redigeringen sker i iframen (edit.js), som ikke kan nå appen. */
export function Canvas({ ref, url, html, source, revision, clip, ...on }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [space, setSpace] = useState(0)
  const width = widthOf(url)
  const scale = space / width
  const [ready, setReady] = useState(false)
  const loaded = useRef(false)
  const latest = useRef({ html, on })
  latest.current = { html, on }

  const send = useCallback((type: string, data = {}) => {
    frame.current?.contentWindow?.postMessage({ offstage: 'canvas', type, ...data }, '*')
  }, [])
  const focus = useCallback(() => frame.current?.focus(), [])
  useImperativeHandle(ref, () => ({ send, focus }), [send, focus])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSpace(Math.min(width, (height * 16) / 9))
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.offstage !== 'canvas') return
      const { on } = latest.current
      const m = e.data
      if (m.type === 'ready') setReady(true)
      else if (m.type === 'change') on.onChange(m)
      else if (m.type === 'loaded') on.onLoaded(m.rev)
      else if (m.type === 'cursor') on.onCursor({ x: m.x, y: m.y })
      else if (m.type === 'state') on.onState(m)
      else if (m.type === 'key') on.onKey(m)
      else if (m.type === 'file') on.onFile(m.name, m.bytes)
      else if (m.type === 'clip') clip.current = { html: m.html, system: m.system }
      else if (m.type === 'paste') on.onPaste(m.html)
      else if (m.type === 'copied') on.onCopied(m.html, m.text)
      else if (m.type === 'look') on.onLook(m.styles)
      else if (m.type === 'menu') {
        const r = frame.current!.getBoundingClientRect()
        const s = r.width / frame.current!.offsetWidth
        on.onMenu(r.left + m.x * s, r.top + m.y * s)
      }
      else if (m.type === 'thread') on.onThread(m.id)
      else if (m.type === 'codeNew') on.onCodeNew(m.id, m.code)
      else if (m.type === 'openCode') on.onOpenCode(m.id)
      else if (m.type === 'codeErrors') on.onCodeErrors(m.errors)
      else if (m.type === 'table') on.onTable(m.rows)
      else if (m.type === 'failed') on.onFailed(m.message)
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [clip])

  useEffect(() => {
    if (!ready) return
    const { html, on } = latest.current
    const shared = on.onLoad(!loaded.current)
    send('load', { html, ...shared, live: !!shared, source, clip: clip.current })
    if (!loaded.current) on.onReady()
    loaded.current = true
  }, [ready, revision, source, send, clip])
  useEffect(() => {
    if (ready) send('scale', { scale })
  }, [ready, scale, send])

  return (
    <div className="frame" ref={box}>
      <iframe
        ref={frame}
        src={url}
        title="Lærred"
        sandbox="allow-scripts"
        style={{ width, height: heightFor(width), transform: `translate(-50%, -50%) scale(${scale})` }}
      />
    </div>
  )
}
