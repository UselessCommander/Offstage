import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CANVAS, CanvasLink, type SharedDeck } from './collab/shared'
import { approve } from './code/trust'
import { varsOf } from './code/look'
import { type Code, type Deck, hasCodes, sentLooks } from './deck'

export type CanvasChange = { html: string; key: string; rev: number; seq: number; gesture: string }

const LIMIT = 100

/** Præsentationen med fortryd, og en kopi i Rust, som slides vises fra. */
export function useDeck(onError: (message: string) => void) {
  const [deck, setDeck] = useState<Deck | null>(null)
  /** Den udgave, Rust har modtaget. Slides må først indlæses derfra. */
  const [ready, setReady] = useState<Deck | null>(null)
  const [saved, setSaved] = useState<Deck | null>(null)
  const [past, setPast] = useState<Deck[]>([])
  const [future, setFuture] = useState<Deck[]>([])
  const current = useRef<Deck | null>(null)
  /** Tæller op, når indholdet ændres udefra, og lærredet skal følge med. */
  const [revision, setRevision] = useState(0)
  const lastEdit = useRef({ key: '', at: 0 })
  const sending = useRef<Promise<unknown>>(Promise.resolve())

  /** Under et samarbejde bor præsentationen her, og `deck` er kun et billede af den. */
  const shared = useRef<SharedDeck | null>(null)
  /** Ser du kun med i andres samarbejde, kan intet ændres. */
  const locked = useRef(false)
  const isLocked = useCallback(() => locked.current, [])
  const link = useRef<CanvasLink | null>(null)
  const [undoable, setUndoable] = useState<{ undo: boolean; redo: boolean } | null>(null)

  /** Må koden i præsentationen køre? */
  const codeOn = useRef(false)
  const [, setLooked] = useState('')

  const show = useCallback((next: Deck) => {
    current.current = next
    setDeck(next)
  }, [])

  /** Tager en ny præsentation i brug, som Rust allerede kender. */
  const replace = useCallback(({ look: _, ...next }: Deck, isSaved: boolean) => {
    show(next)
    setReady(next)
    setSaved(isSaved ? next : null)
    setPast([])
    setFuture([])
  }, [show])

  /** Går ind i et samarbejde (eller ud igen med null). */
  const attach = useCallback((next: SharedDeck | null, viewing = false) => {
    shared.current = next
    locked.current = viewing
    link.current = null
    setPast([])
    setFuture([])
    setUndoable(next && { undo: false, redo: false })
    if (!next) return
    const version = current.current?.version ?? 1
    show(next.deck(version))
    next.doc.on('update', (_: Uint8Array, origin: unknown) => {
      if (shared.current !== next) return
      show(next.deck(version))
      if (origin !== CANVAS) setRevision((r) => r + 1)
    })
    const stack = () => setUndoable({ undo: next.undo.undoStack.length > 0, redo: next.undo.redoStack.length > 0 })
    next.undo.on('stack-item-added', stack)
    next.undo.on('stack-item-popped', stack)
    next.undo.on('stack-cleared', stack)
  }, [show])

  /** Det, lærredet skal vise. `first` er, når det lige er indlæst. */
  const canvasLoad = useCallback((slide: string, first: boolean) => {
    if (!shared.current) return null
    if (first || !link.current) link.current = new CanvasLink(shared.current, slide)
    return link.current.load()
  }, [])
  const canvasLoaded = useCallback((rev: number) => link.current?.loaded(rev), [])

  /** Ændringer med samme nøgle lige efter hinanden bliver til ét fortryd-trin. */
  const change = useCallback((edit: (deck: Deck) => Deck, key = '') => {
    const before = current.current
    if (!before || locked.current) return
    if (shared.current) {
      if (!key) shared.current.undo.stopCapturing()
      return shared.current.commit(edit(before))
    }
    const now = Date.now()
    const merge = key !== '' && key === lastEdit.current.key && now - lastEdit.current.at < 1200
    lastEdit.current = { key, at: now }
    if (!merge) setPast((p) => [...p.slice(1 - LIMIT), before])
    setFuture([])
    show(edit(before))
  }, [show])

  /** En ændring, som ikke kommer fra lærredet, men som det skal vise. */
  const changeOutside = useCallback((edit: (deck: Deck) => Deck, key = '') => {
    change(edit, key)
    setRevision((r) => r + 1)
  }, [change])
  const now = useCallback(() => current.current, [])

  const canvasChange = useCallback((slide: string, m: CanvasChange) => {
    if (locked.current) return
    if (shared.current) {
      if (link.current?.change(m.html, m.rev, m.seq, m.gesture)) setRevision((r) => r + 1)
      return
    }
    change((d) => ({ ...d, slides: d.slides.map((s) => (s.id === slide ? { ...s, html: m.html } : s)) }), m.key && `canvas-${m.key}${slide}`)
  }, [change])

  /** Retter hele historikken, så fortryd ikke bringer det gamle tilbage. */
  const rewrite = useCallback((edit: (deck: Deck) => Deck) => {
    if (!current.current || locked.current) return
    if (shared.current) return shared.current.commit(edit(current.current), false)
    show(edit(current.current))
    setPast((p) => p.map(edit))
    setFuture((f) => f.map(edit))
    setRevision((r) => r + 1)
  }, [show])

  const undo = () => {
    if (locked.current) return
    if (shared.current) return void shared.current.undo.undo()
    const target = past.at(-1)
    if (!target || !deck) return
    lastEdit.current.key = ''
    setPast(past.slice(0, -1))
    setFuture([deck, ...future])
    show(target)
    setRevision((r) => r + 1)
  }
  const redo = () => {
    if (locked.current) return
    if (shared.current) return void shared.current.undo.redo()
    const target = future[0]
    if (!target || !deck) return
    lastEdit.current.key = ''
    setFuture(future.slice(1))
    setPast([...past, deck])
    show(target)
    setRevision((r) => r + 1)
  }

  /** Sender det nyeste til Rust, ét kald ad gangen og i rækkefølge. */
  const sync = useCallback(() => {
    const work = async () => {
      const next = current.current
      if (!next) return
      const look = hasCodes(next) ? { vars: varsOf(next), run: codeOn.current } : undefined
      await invoke('set_deck', { deck: look ? { ...next, look } : next })
      if (look) sentLooks.set(next, look)
      setReady(next)
      setLooked(JSON.stringify(look) ?? '')
    }
    const run = sending.current.then(work)
    sending.current = run.catch(() => {})
    return run
  }, [])

  // Venter på en pause, men højst et sekund, når andre ændrer noget hele tiden.
  const waitingSince = useRef(0)
  useEffect(() => {
    if (!deck || deck === ready) {
      waitingSince.current = 0
      return
    }
    waitingSince.current ||= Date.now()
    const wait = Math.max(0, Math.min(250, waitingSince.current + 1000 - Date.now()))
    const timer = setTimeout(() => {
      waitingSince.current = 0
      sync().catch((e) => onError(String(e)))
    }, wait)
    return () => clearTimeout(timer)
  }, [deck, ready, sync, onError])

  const save = useCallback(async (path: string | null) => {
    await sync()
    const written = current.current
    if (shared.current) await invoke('set_shared', shared.current.state())
    await invoke('save_deck', { path })
    setSaved(written)
  }, [sync])

  /** Skifter det, koden kan se og må, og viser slides igen. */
  const allowCode = useCallback((on: boolean) => {
    codeOn.current = on
    if (current.current && hasCodes(current.current)) void sync().catch((e) => onError(String(e)))
  }, [sync, onError])
  /** Ny eller rettet kode til et element. Det, du selv skriver, er godkendt. */
  const setCode = useCallback((slide: string, id: string, code: Code | null, key = '', mine = true) => {
    if (code && mine) approve([code])
    change((d) => ({ ...d, slides: d.slides.map((s) => {
      if (s.id !== slide) return s
      const { [id]: _, ...rest } = s.codes ?? {}
      const codes = code ? { ...rest, [id]: code } : rest
      return { ...s, codes: Object.keys(codes).length ? codes : undefined }
    }) }), key)
  }, [change])

  /** Sørger for, at der bliver gemt, selv om slides er de samme. */
  const touch = useCallback(() => setSaved(null), [])

  return {
    deck, ready, revision, dirty: deck !== saved, replace, change, changeOutside, now, rewrite, undo, redo,
    canUndo: undoable ? undoable.undo : past.length > 0,
    canRedo: undoable ? undoable.redo : future.length > 0,
    sync, save, touch, isLocked, attach, canvasLoad, canvasLoaded, canvasChange, allowCode, setCode,
  }
}
