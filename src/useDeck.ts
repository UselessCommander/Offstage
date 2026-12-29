import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Deck } from './deck'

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

  const show = useCallback((next: Deck) => {
    current.current = next
    setDeck(next)
  }, [])

  /** Tager en ny præsentation i brug, som Rust allerede kender. */
  const replace = useCallback((next: Deck, isSaved: boolean) => {
    show(next)
    setReady(next)
    setSaved(isSaved ? next : null)
    setPast([])
    setFuture([])
  }, [show])

  /** Ændringer med samme nøgle lige efter hinanden bliver til ét fortryd-trin. */
  const change = useCallback((edit: (deck: Deck) => Deck, key = '') => {
    const before = current.current
    if (!before) return
    const now = Date.now()
    const merge = key !== '' && key === lastEdit.current.key && now - lastEdit.current.at < 1200
    lastEdit.current = { key, at: now }
    if (!merge) setPast((p) => [...p.slice(1 - LIMIT), before])
    setFuture([])
    show(edit(before))
  }, [show])

  /** Retter hele historikken, så fortryd ikke bringer det gamle tilbage. */
  const rewrite = useCallback((edit: (deck: Deck) => Deck) => {
    if (!current.current) return
    show(edit(current.current))
    setPast((p) => p.map(edit))
    setFuture((f) => f.map(edit))
    setRevision((r) => r + 1)
  }, [show])

  const undo = () => {
    const target = past.at(-1)
    if (!target || !deck) return
    lastEdit.current.key = ''
    setPast(past.slice(0, -1))
    setFuture([deck, ...future])
    show(target)
    setRevision((r) => r + 1)
  }
  const redo = () => {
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
      await invoke('set_deck', { deck: next })
      setReady(next)
    }
    const run = sending.current.then(work)
    sending.current = run.catch(() => {})
    return run
  }, [])

  useEffect(() => {
    if (!deck || deck === ready) return
    const timer = setTimeout(() => sync().catch((e) => onError(String(e))), 250)
    return () => clearTimeout(timer)
  }, [deck, ready, sync, onError])

  const save = useCallback(async (path: string | null) => {
    await sync()
    const written = current.current
    await invoke('save_deck', { path })
    setSaved(written)
  }, [sync])

  return { deck, ready, revision, dirty: deck !== saved, replace, change, rewrite, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, sync, save }
}
