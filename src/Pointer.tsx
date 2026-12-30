import { emit, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useRef } from 'react'
import { act } from './present'

type Zoom = [number, number, number]

/** Slidet ligger midt i kassen i 16:9. */
function area(el: Element) {
  const r = el.getBoundingClientRect()
  const w = Math.min(r.width, (r.height * 16) / 9)
  const h = (w * 9) / 16
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, w, h, r }
}
/** Zoom om et punkt på slidet, udtrykt i procent af kassen. */
export function zoomStyle(zoom: Zoom | null, box: { width: number; height: number } | null) {
  if (!zoom || !box) return {}
  const w = Math.min(box.width, (box.height * 16) / 9)
  const h = (w * 9) / 16
  const [x, y, scale] = zoom
  return {
    transform: `scale(${scale})`,
    transformOrigin: `${(((box.width - w) / 2 + x * w) / box.width) * 100}% ${(((box.height - h) / 2 + y * h) / box.height) * 100}%`,
  }
}

/** Laserprikken og zoom. Prikken ses i begge vinduer, uanset hvor musen er. */
export function Pointer({ laser, zooming, zoom }: { laser: boolean; zooming: boolean; zoom: Zoom | null }) {
  const box = useRef<HTMLDivElement>(null)
  const dot = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean; from: Zoom | null } | null>(null)
  const waiting = useRef<string | null>(null)

  const show = (point: { x: number; y: number } | null) => {
    const el = dot.current
    if (!el || !box.current) return
    if (!point) return void (el.style.opacity = '0')
    const a = area(box.current)
    el.style.opacity = '1'
    el.style.left = `${a.left - a.r.left + point.x * a.w}px`
    el.style.top = `${a.top - a.r.top + point.y * a.h}px`
    el.style.setProperty('--size', `${a.w * 0.012}px`)
  }
  const own = getCurrentWindow().label
  useEffect(() => {
    if (!laser) return
    const listening = listen<{ from: string; at: { x: number; y: number } | null }>('laser', ({ payload }) => { if (payload.from !== own) show(payload.at) })
    return () => void listening.then((off) => off())
  }, [laser, own])

  const at = (e: { clientX: number; clientY: number }) => {
    const a = area(box.current!)
    return { x: (e.clientX - a.left) / a.w, y: (e.clientY - a.top) / a.h }
  }
  const tell = useRef<{ x: number; y: number } | null | undefined>(undefined)
  const point = (next: { x: number; y: number } | null) => {
    show(next)
    if (tell.current === undefined) requestAnimationFrame(() => {
      void emit('laser', { from: own, at: tell.current ?? null })
      tell.current = undefined
    })
    tell.current = next
  }
  const zoomTo = (x: number, y: number, scale: number) => {
    if (waiting.current === null) requestAnimationFrame(() => {
      void act(waiting.current!)
      waiting.current = null
    })
    waiting.current = `zoom:${x.toFixed(4)},${y.toFixed(4)},${scale.toFixed(3)}`
  }

  useEffect(() => {
    const el = box.current
    if (!el || !zooming) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const now = zoom ?? [at(e).x, at(e).y, 1]
      zoomTo(now[0], now[1], Math.min(6, Math.max(1, now[2] * Math.exp(-e.deltaY * 0.0025))))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zooming, zoom])

  if (!laser && !zooming) return null
  return (
    <div
      className="pointer"
      ref={box}
      data-tool={zooming ? (zoom ? 'pan' : 'zoom') : 'laser'}
      onPointerMove={(e) => {
        if (laser) point(at(e))
        const d = drag.current
        if (!zooming || !d) return
        const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
        if (Math.hypot(dx, dy) > 4) d.moved = true
        if (!d.moved || !d.from) return
        const a = area(box.current!)
        const [x, y, scale] = d.from
        zoomTo(Math.min(1, Math.max(0, x - dx / a.w / (scale - 1))), Math.min(1, Math.max(0, y - dy / a.h / (scale - 1))), scale)
      }}
      onPointerLeave={() => laser && point(null)}
      onPointerDown={(e) => {
        if (!zooming || e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, moved: false, from: zoom }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (!d || d.moved) return
        if (zoom) zoomTo(0, 0, 1)
        else zoomTo(at(e).x, at(e).y, 2.2)
      }}
    >
      {laser && <div className="laser" ref={dot} />}
    </div>
  )
}
