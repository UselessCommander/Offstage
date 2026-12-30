import { Channel, invoke } from '@tauri-apps/api/core'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { CanvasApi } from '../Canvas'
import type { useDeck } from '../useDeck'
import { REMOTE, SharedDeck } from './shared'

/** Samme numre som i collab.rs. */
const SYNC = 1
const PRESENCE = 2
const LEFT = 3
const JOINED = 10
const CONNECTED = 11
const RECONNECTING = 12
const ENDED = 13

const COLORS = ['#c2410c', '#1d4ed8', '#a21caf', '#0f766e', '#b91c1c', '#6d28d9', '#4d7c0f', '#be185d']
const HEARTBEAT = 3000

type Look = { slide?: string; x?: number; y?: number; paths?: string[] }
export type Person = { id: number; name: string; color: string; slide?: string }
type Status = 'off' | 'starting' | 'host' | 'guest'

type Options = {
  store: ReturnType<typeof useDeck>
  canvas: RefObject<CanvasApi | null>
  onJoined: (firstSlide: string) => void
  onMessage: (message: string) => void
}

const savedName = () => {
  try {
    return localStorage.getItem('collabName') ?? ''
  } catch {
    return ''
  }
}

function packet(kind: number, to: number, payload: Uint8Array) {
  const bytes = new Uint8Array(payload.length + 5)
  bytes[0] = kind
  new DataView(bytes.buffer).setUint32(1, to, true)
  bytes.set(payload, 5)
  return bytes
}
const send = (kind: number, payload: Uint8Array, to = 0) => void invoke('collab_send', packet(kind, to, payload))

export function useCollab({ store, canvas, onJoined, onMessage }: Options) {
  const [status, setStatus] = useState<Status>('off')
  const [codes, setCodes] = useState({ edit: '', view: '' })
  /** Du ser kun med. */
  const [viewing, setViewing] = useState(false)
  const [online, setOnline] = useState(true)
  const [people, setPeople] = useState<Person[]>([])
  const [error, setError] = useState('')
  const [name, setNameState] = useState(savedName)

  const latest = useRef({ store, onJoined, onMessage, name })
  latest.current = { store, onJoined, onMessage, name }
  const deck = useRef<SharedDeck | null>(null)
  /** Stiger for hvert samarbejde, så sene beskeder fra det forrige bliver ignoreret. */
  const run = useRef(0)
  const mine = useRef<Look>({ paths: [] })
  const peers = useRef(new Map<number, Person & Look>())
  const active = status === 'host' || status === 'guest'
  const isActive = useRef(false)
  isActive.current = active

  const setName = (value: string) => {
    setNameState(value)
    try {
      localStorage.setItem('collabName', value)
    } catch {
      // Navnet huskes så bare ikke til næste gang.
    }
  }

  // ---------- Hvem er her ----------

  /** Markører går uden om React, for de kommer op til 20 gange i sekundet pr. person. */
  const showPeers = useCallback(() => {
    const here = [...peers.current.values()].filter((p) => p.slide === mine.current.slide)
    canvas.current?.send('peers', { peers: here })
  }, [canvas])

  const updatePeople = useCallback(() => {
    const next = [...peers.current.values()].map(({ id, name, color, slide }) => ({ id, name, color, slide }))
    setPeople((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
    showPeers()
  }, [showPeers])

  const sendPresence = useCallback(() => {
    if (!isActive.current) return
    const text = JSON.stringify({ name: latest.current.name.trim().slice(0, 30) || 'Gæst', ...mine.current })
    send(PRESENCE, new TextEncoder().encode(text))
  }, [])

  const look = useCallback((next: Look) => {
    const before = JSON.stringify(mine.current)
    mine.current = { ...mine.current, ...next }
    if (JSON.stringify(mine.current) !== before) {
      if ('slide' in next) showPeers()
      sendPresence()
    }
  }, [sendPresence, showPeers])

  useEffect(() => {
    if (!active) return
    sendPresence()
    const timer = setInterval(sendPresence, HEARTBEAT)
    return () => clearInterval(timer)
  }, [active, sendPresence, name])

  // ---------- Forbindelsen ----------

  const detach = useCallback(async () => {
    run.current++
    const shared = deck.current
    deck.current = null
    peers.current.clear()
    setPeople([])
    setStatus('off')
    setCodes({ edit: '', view: '' })
    setViewing(false)
    setOnline(true)
    if (shared) {
      // Gemmes i filen, så ændringer hver for sig kan flettes næste gang.
      await invoke('set_shared', shared.state())
      latest.current.store.attach(null)
      latest.current.store.touch()
    }
  }, [])

  const adopt = useCallback((shared: SharedDeck, view = false) => {
    deck.current = shared
    latest.current.store.attach(shared, view)
    shared.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE && deck.current === shared) send(SYNC, update)
    })
  }, [])

  const listen = useCallback((waiting: SharedDeck | null, view = false) => {
    const me = ++run.current
    let opening = false
    const channel = new Channel<ArrayBuffer>()
    channel.onmessage = (message) => {
      if (run.current !== me) return
      const bytes = new Uint8Array(message)
      const from = new DataView(bytes.buffer, bytes.byteOffset).getUint32(1, true)
      const payload = bytes.slice(5)
      switch (bytes[0]) {
        case JOINED:
          if (deck.current) send(SYNC, deck.current.state(), from)
          sendPresence()
          break
        case CONNECTED:
          setOnline(true)
          if (deck.current) send(SYNC, deck.current.state())
          sendPresence()
          break
        case SYNC:
          if (deck.current) deck.current.apply(payload)
          else if (waiting) {
            const shared = waiting
            shared.apply(payload)
            if (!shared.id || opening) break
            opening = true
            // Rust skal kende slides, før de kan vises.
            const first = shared.deck(1)
            invoke('set_deck', { deck: first }).then(() => {
              if (run.current !== me) return
              latest.current.store.replace(first, false)
              adopt(shared, view)
              latest.current.onJoined(first.slides[0]?.id ?? '')
            }, (e) => latest.current.onMessage(String(e)))
          }
          break
        case PRESENCE: {
          const seen = JSON.parse(new TextDecoder().decode(payload)) as Look & { name: string }
          const paths = Array.isArray(seen.paths) ? seen.paths.filter((p) => typeof p === 'string').slice(0, 50) : []
          const point = typeof seen.x === 'number' && typeof seen.y === 'number' ? { x: seen.x, y: seen.y } : {}
          peers.current.set(from, {
            id: from, name: String(seen.name).slice(0, 30), color: COLORS[from % COLORS.length], slide: seen.slide, paths, ...point,
          })
          updatePeople()
          break
        }
        case LEFT:
          peers.current.delete(from)
          updatePeople()
          break
        case RECONNECTING:
          setOnline(false)
          peers.current.clear()
          updatePeople()
          break
        case ENDED:
          void detach().then(() => {
            void invoke('collab_stop')
            latest.current.onMessage('Værten har stoppet samarbejdet. Du har din egen kopi, som du kan gemme.')
          })
          break
      }
    }
    return channel
  }, [adopt, detach, sendPresence, updatePeople])

  /** Det fælles dokument fra sidst, opdateret med det, der er ændret siden. */
  const prepare = useCallback(async () => {
    const state = new Uint8Array(await invoke<ArrayBuffer>('get_shared'))
    const shared = new SharedDeck(state)
    const current = latest.current.store.deck
    if (current) shared.commit(current, false)
    return shared
  }, [])

  const host = useCallback(async () => {
    setStatus('starting')
    setError('')
    try {
      const shared = await prepare()
      const channel = listen(null)
      const invitation = await invoke<{ edit: string; view: string }>('collab_host', { deck: shared.id, channel })
      adopt(shared)
      setCodes(invitation)
      setStatus('host')
    } catch (e) {
      setStatus('off')
      setError(String(e))
    }
  }, [adopt, listen, prepare])

  /** Er det en kopi af den præsentation, du har åben? Så flettes den i stedet for at blive skiftet ud. */
  const isMine = useCallback(async (invitation: string) => {
    setError('')
    const target = await invoke<{ deck: string; view: boolean }>('collab_deck', { code: invitation }).catch((e) => {
      setError(String(e))
      return null
    })
    if (!target) return null
    if (target.view) return { keep: false, view: true }
    const state = new Uint8Array(await invoke<ArrayBuffer>('get_shared'))
    return { keep: state.length > 0 && new SharedDeck(state).id === target.deck, view: false }
  }, [])

  const join = useCallback(async (invitation: string, keep: boolean, view: boolean) => {
    setStatus('starting')
    setError('')
    try {
      if (keep) {
        const shared = await prepare()
        const channel = listen(null)
        adopt(shared)
        await invoke('collab_join', { code: invitation, fresh: false, channel })
      } else {
        await invoke('collab_join', { code: invitation, fresh: true, channel: listen(new SharedDeck(), view) })
      }
      setViewing(view)
      setStatus('guest')
      latest.current.onMessage('')
      return true
    } catch (e) {
      await detach()
      setError(String(e))
      return false
    }
  }, [adopt, detach, listen, prepare])

  const stop = useCallback(async () => {
    await detach()
    await invoke('collab_stop')
  }, [detach])

  return { status, active, codes, viewing, online, people, error, name, setName, host, join, isMine, stop, look, showPeers }
}

export type Collab = ReturnType<typeof useCollab>
