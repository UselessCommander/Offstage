import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import type { Prototype, PrototypeStatus } from './prototype'

export const sendInput = (input: Record<string, unknown>) => void invoke('prototype_input', { input }).catch(() => {})

/** Livebillede af den prototype, publikum ser. Det, man gør her, sker hos dem. */
export function Mirror({ status, prototype }: { status: PrototypeStatus; prototype: Prototype | undefined }) {
  const image = useRef<HTMLImageElement>(null)
  const [src, setSrc] = useState('')
  const live = status.state === 'live'

  useEffect(() => {
    if (!live) return
    let stopped = false
    let last = ''
    const loop = async () => {
      while (!stopped) {
        const start = performance.now()
        try {
          const next = URL.createObjectURL(new Blob([await invoke<ArrayBuffer>('prototype_frame')]))
          if (stopped) return URL.revokeObjectURL(next)
          setSrc(next)
          // Det gamle billede må først slippes, når det nye er tegnet.
          const old = last
          last = next
          if (old) setTimeout(() => URL.revokeObjectURL(old), 400)
        } catch { /* Vinduet er på vej væk eller skifter side. */ }
        await new Promise((r) => setTimeout(r, Math.max(15, 70 - (performance.now() - start))))
      }
    }
    void loop()
    return () => {
      stopped = true
      if (last) URL.revokeObjectURL(last)
    }
  }, [live])

  const moving = useRef<Record<string, unknown> | null>(null)
  const at = (e: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const r = image.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, ctrl: e.ctrlKey }
  }
  const flush = () => {
    if (moving.current) sendInput(moving.current)
    moving.current = null
  }

  useEffect(() => {
    const el = image.current
    if (!el || !live) return
    let waiting: { x: number; y: number; dx: number; dy: number } | null = null
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const lines = e.deltaMode === 1 ? 40 : 1
      // Samme fornemmelse, uanset hvor stort livebilledet er.
      const scale = Math.min(2.5, (prototype?.width ?? 1440) / el.getBoundingClientRect().width)
      if (!waiting) {
        requestAnimationFrame(() => {
          if (waiting) sendInput({ type: 'scroll', ...waiting })
          waiting = null
        })
      }
      waiting = { x: at(e).x, y: at(e).y, dx: (waiting?.dx ?? 0) + e.deltaX * lines * scale, dy: (waiting?.dy ?? 0) + e.deltaY * lines * scale }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [live, prototype?.width])

  return (
    <div className="mirror">
      {status.state === 'opening' && <p>Åbner prototypen …</p>}
      {status.state === 'failed' && <p role="alert">Siden svarer ikke. Publikum ser det gemte billede.<br />Tryk Esc for at gå tilbage til slidet.</p>}
      {live && (
        <img
          ref={image}
          src={src || undefined}
          alt="Prototypen, som publikum ser den"
          draggable={false}
          style={{ aspectRatio: prototype && `${prototype.width} / ${prototype.height}` }}
          onPointerMove={(e) => {
            if (!moving.current) requestAnimationFrame(flush)
            moving.current = { type: 'move', ...at(e) }
          }}
          onPointerDown={(e) => {
            if (e.button) return
            e.currentTarget.setPointerCapture(e.pointerId)
            moving.current = null
            sendInput({ type: 'down', ...at(e) })
          }}
          onPointerUp={(e) => {
            if (e.button) return
            flush()
            sendInput({ type: 'up', ...at(e) })
          }}
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
    </div>
  )
}
