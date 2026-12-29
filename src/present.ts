import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useState } from 'react'
import type { Deck } from './deck'

export type PresentView = {
  index: number
  count: number
  black: boolean
  notes: boolean
  dual: boolean
  connected: boolean
  elapsed: number
  running: boolean
}

const actions: Record<string, string> = {
  ArrowRight: 'next',
  ArrowDown: 'next',
  PageDown: 'next',
  ' ': 'next',
  ArrowLeft: 'previous',
  ArrowUp: 'previous',
  PageUp: 'previous',
  Home: 'first',
  End: 'last',
  b: 'black',
  '.': 'black',
  n: 'notes',
}

export const act = (action: string) => invoke('present_action', { action })
export const stop = () => invoke('present_stop')

function press(key: string) {
  if (key === 'Escape') void stop()
  else {
    const action = actions[key] ?? actions[key.toLowerCase()]
    if (action) void act(action)
    return !!action
  }
  return true
}

/** Tilstanden kommer fra Rust. Taster virker, uanset om appen eller et slide har fokus. */
export function usePresentation() {
  const [view, setView] = useState<PresentView | null>(null)
  const [deck, setDeck] = useState<Deck | null>(null)
  const [received, setReceived] = useState(0)

  useEffect(() => {
    const update = (next: PresentView | null) => {
      if (!next) return
      setView(next)
      setReceived(performance.now())
    }
    const listening = listen<PresentView | null>('present', (e) => update(e.payload))
    void listening.then(() => invoke<PresentView | null>('present_view').then(update))
    void invoke<Deck>('get_deck').then(setDeck)

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (press(e.key)) e.preventDefault()
    }
    const onMessage = (e: MessageEvent) => {
      const ours = [...document.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)
      if (ours && e.data?.suffloer === 'key' && typeof e.data.key === 'string') press(e.data.key)
    }
    addEventListener('keydown', onKey)
    addEventListener('message', onMessage)
    return () => {
      void listening.then((off) => off())
      removeEventListener('keydown', onKey)
      removeEventListener('message', onMessage)
    }
  }, [])

  return { view, deck, received }
}
