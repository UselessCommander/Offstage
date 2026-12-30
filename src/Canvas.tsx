import { type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import { type Code, heightFor, widthOf } from './deck'
import type { CanvasChange } from './useDeck'

export type Info = {
  count: number
  /** Hele ting, der kan flyttes. En gruppe tæller som én. */
  units: number
  kind: 'text' | 'image' | 'video' | 'audio' | 'svg' | 'box' | 'prototype' | 'chart' | 'table' | 'code' | 'mixed'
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
  /** Beskæring: er den i gang, og hvor meget er billedet forstørret i procent? */
  crop: { on: boolean; zoom: number } | null
  cropable: boolean
  /** Afspilningen af en lyd eller video. */
  media: { auto: boolean; loop: boolean; muted: boolean; controls: boolean } | null
  list: '' | 'ul' | 'ol'
  listable: boolean
  /** Hvor teksten står i højden. Tom, når der ikke er plads at flytte den i. */
  vertical: '' | 'top' | 'middle' | 'bottom'
  link: string
  /** Linket gælder de markerede ord og ikke hele elementet. */
  linkText: boolean
  /** En tom plads til et billede. */
  spot: boolean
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
  /** Zoomer ind og ud omkring midten. 0 passer slidet ind. */
  zoomBy: (factor: number) => void
  zoomTo: (zoom: number) => void
}
export type CodeError = { message: string; line: number }
export type Clip = { html: string; system: boolean }

type Props = {
  ref: Ref<CanvasApi>
  url: string
  html: string
  source: string
  revision: number
  /** 1 er slidets fulde størrelse. 0 er, så det lige passer. */
  zoom: number
  onZoom: (zoom: number) => void
  onScale: (scale: number) => void
  onPickImage: () => void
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
  onMenu: (x: number, y: number, word: string, only: boolean) => void
  /** Ord fra slidet, der skal slås op i ordbogen. */
  onSpell: (words: string[]) => void
  onTable: (rows: string[][]) => void
  onThread: (id: string) => void
  /** Koden til en kopi af et kodeelement. */
  onCodeNew: (id: string, code: Code) => void
  onOpenCode: (id: string) => void
  onCodeErrors: (errors: Record<string, CodeError>) => void
  onFailed: (message: string) => void
}

/** Slidet i redigeringstilstand. Selve redigeringen sker i iframen (edit.js), som ikke kan nå appen. */
const LEAST = 0.1
const MOST = 4

export function Canvas({ ref, url, html, source, revision, zoom, clip, ...on }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [space, setSpace] = useState(0)
  const width = widthOf(url)
  /** Bredden på skærmen. Procenten regnes altid ud fra 1920, også når slidet er lavet til en mindre skærm. */
  const size = zoom ? Math.round(zoom * 1920) : space
  const scale = size / width
  const [ready, setReady] = useState(false)
  const loaded = useRef(false)
  const latest = useRef({ html, on, zoom, size })
  latest.current = { html, on, zoom, size }
  const height = Math.floor((size * 9) / 16)

  const send = useCallback((type: string, data = {}) => {
    frame.current?.contentWindow?.postMessage({ offstage: 'canvas', type, ...data }, '*')
  }, [])
  const focus = useCallback(() => frame.current?.focus(), [])
  /** Det punkt på slidet, der skal blive under musen, mens der zoomes. */
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null)
  const zoomAt = useCallback((next: number, x?: number, y?: number) => {
    const { zoom, size, on } = latest.current
    if (!next) return on.onZoom(0)
    const to = Math.min(MOST, Math.max(LEAST, next))
    const area = box.current!.getBoundingClientRect()
    const slide = frame.current!.getBoundingClientRect()
    const at = { x: x ?? area.left + area.width / 2, y: y ?? area.top + area.height / 2 }
    if (Math.abs(to - (zoom || size / 1920)) < 0.001) return
    anchor.current = { ...at, fx: (at.x - slide.left) / slide.width, fy: (at.y - slide.top) / slide.height }
    on.onZoom(to)
  }, [])
  const zoomBy = useCallback((factor: number, x?: number, y?: number) => zoomAt((latest.current.zoom || latest.current.size / 1920) * factor, x, y), [zoomAt])
  useLayoutEffect(() => {
    const at = anchor.current
    anchor.current = null
    if (!at || !zoom) return
    const slide = frame.current!.getBoundingClientRect()
    box.current!.scrollLeft += slide.left + at.fx * slide.width - at.x
    box.current!.scrollTop += slide.top + at.fy * slide.height - at.y
  }, [zoom, size])
  // Nyt slide med samme zoom: begynd midt på det.
  useLayoutEffect(() => {
    const el = box.current!
    el.scrollTo((el.scrollWidth - el.clientWidth) / 2, (el.scrollHeight - el.clientHeight) / 2)
  }, [])
  useEffect(() => { if (size) latest.current.on.onScale(size / 1920) }, [size])
  useImperativeHandle(ref, () => ({ send, focus, zoomBy, zoomTo: zoomAt }), [send, focus, zoomBy, zoomAt])

  useEffect(() => {
    // Holderen udenom ændrer sig ikke, når der kommer rullebjælker.
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSpace(Math.min(width, (height * 16) / 9))
    })
    observer.observe(box.current!.parentElement!)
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
        on.onMenu(r.left + m.x * s, r.top + m.y * s, String(m.word ?? ''), !!m.only)
      }
      else if (m.type === 'spell') on.onSpell(m.words)
      else if (m.type === 'pickImage') on.onPickImage()
      else if (m.type === 'wheel' || m.type === 'pinch' || m.type === 'pan') {
        const r = frame.current!.getBoundingClientRect()
        const s = r.width / frame.current!.offsetWidth
        const [x, y] = [r.left + m.x * s, r.top + m.y * s]
        if (m.type === 'pan') box.current!.scrollBy(-m.dx, -m.dy)
        else if (m.type === 'pinch') zoomBy(m.factor, x, y)
        else if (m.zoom) zoomBy(Math.exp(-Math.max(-60, Math.min(60, m.dy)) / 180), x, y)
        else box.current!.scrollBy(m.dx, m.dy)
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
  }, [clip, zoomBy])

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
    <div className="frame">
      <div className="canvas-area" ref={box} data-zoomed={zoom > 0}>
      <div className="canvas-sheet" style={{ width: size, height }}>
      <iframe
        ref={frame}
        src={url}
        aria-label="Lærred"
        sandbox="allow-scripts"
        style={{ width, height: heightFor(width), transform: `scale(${scale})` }}
      />
      </div>
      </div>
    </div>
  )
}
