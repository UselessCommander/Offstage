import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Deck, type Slide, tellSlide } from './deck'
import { sendInput } from './Mirror'
import { pageOf, type PrototypeStatus, prototypesOf } from './prototype'

export type PresentView = {
  index: number
  count: number
  step: number
  steps: number
  next: number | null
  previous: number | null
  minutes: number | null
  laser: boolean
  zoom: [number, number, number] | null
  forward: boolean
  black: boolean
  notes: boolean
  dual: boolean
  connected: boolean
  elapsed: number
  running: boolean
  /** En øvelse. Uden dual er der kun din egen skærm og intet publikumsvindue. */
  rehearse: boolean
  /** Tiden på det her slide indtil nu, også fra tidligere besøg. */
  spent: number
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
  l: 'laser',
}

export const act = (action: string) => invoke('present_action', { action })
export const stop = () => invoke('present_stop')

export const closePrototype = () => invoke('prototype_close')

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
  /** Slidet er en side, der kan scrolles. Den følges ad i begge vinduer. */
  const scrolls = useRef('')
  const current = view && deck?.slides[view.index]
  scrolls.current = current?.scroll ? current.id : ''
  const place = useRef({ slides: [] as Slide[], source: '' })
  place.current = { slides: deck?.slides ?? [], source: current ? current.source : '' }

  const [overview, setOverview] = useState(false)
  const [zooming, setZooming] = useState(false)
  const typed = useRef('')
  const go = useCallback((index: number) => {
    setOverview(false)
    void act(`goto:${index}`)
  }, [])
  /** Taster til oversigt, zoom og slidenumre. Giver true, når tasten er brugt. */
  const local = useRef((_: string): boolean => false)
  local.current = (key) => {
    const name = key.toLowerCase()
    // Publikum skal ikke se oversigten, når du selv har en skærm til den.
    const mine = !!view && (!view.dual || getCurrentWindow().label === 'presenter')
    if (/^\d$/.test(key)) {
      typed.current = (typed.current + key).slice(-3)
      return true
    }
    const number = Number(typed.current)
    typed.current = ''
    if (key === 'Enter') {
      if (number > 0 && view && number <= view.count) go(number - 1)
      return number > 0
    }
    if (name === 'o' && mine) setOverview((on) => !on)
    else if (name === 'z') {
      if (zooming && view?.zoom) void act('zoom:')
      setZooming((on) => !on)
    } else if (key === 'Escape' && overview) setOverview(false)
    else if (key === 'Escape' && (zooming || view?.zoom)) {
      if (view?.zoom) void act('zoom:')
      setZooming(false)
    } else return false
    return true
  }

  const [prototype, setPrototype] = useState<PrototypeStatus | null>(null)
  const isOpen = useRef(false)
  isOpen.current = !!prototype
  /** Prototyper og hjemmesider vises på publikums skærm, og den er der ikke altid i en øvelse. */
  const alone = useRef(false)
  alone.current = !!view?.rehearse && !view.dual
  const shown = useRef(current)
  shown.current = current
  const openPrototype = useCallback((index = 0) => {
    const slide = shown.current
    const found = prototypesOf(slide || undefined)[index]
    if (!slide || !found || isOpen.current || alone.current) return
    // Ellers bliver tasterne hængende i slidet.
    ;(document.activeElement as HTMLElement | null)?.blur()
    void invoke('prototype_open', { page: pageOf(found), slide: slide.id, index }).catch((e) => {
      console.error(e)
      void closePrototype()
    })
  }, [])
  /** Et link viser siden for publikum på samme måde som en prototype. Esc går tilbage til slidet. */
  const openPage = useCallback((url: string) => {
    if (!shown.current || isOpen.current || alone.current) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    // Pladsen findes ikke på slidet, så vinduet kommer bare frem uden at vokse fra et billede.
    void invoke('prototype_open', { page: { url, width: 1440, height: 810 }, slide: shown.current.id, index: 9999 }).catch((e) => {
      console.error(e)
      void closePrototype()
    })
  }, [])
  // Ét af vinduerne indlæser prototypen på forhånd, så den er klar, når der bliver klikket.
  const leading = !!view && getCurrentWindow().label === (view.dual ? 'presenter' : 'audience') && (!view.dual || view.connected)
  const currentId = current ? current.id : ''
  useEffect(() => {
    const [first] = prototypesOf(shown.current || undefined)
    if (!leading || !first) return
    // Vent lidt, så hurtig bladring ikke åbner sider undervejs.
    const timer = setTimeout(() => void invoke('prototype_prepare', { page: pageOf(first), slide: currentId }).catch(console.error), 500)
    return () => clearTimeout(timer)
  }, [leading, currentId])

  useEffect(() => {
    const update = (next: PresentView | null) => {
      if (!next) return
      setView(next)
      setReceived(performance.now())
    }
    const listening = listen<PresentView | null>('present', (e) => update(e.payload))
    void listening.then(() => invoke<PresentView | null>('present_view').then(update))
    void invoke<Deck>('get_deck').then(setDeck)

    const own = getCurrentWindow().label
    const scrolling = listen<{ from: string; slide: string; at: number }>('slide-scroll', ({ payload }) => {
      if (payload.from !== own && payload.slide === scrolls.current) tellSlide(scrolls.current, { offstage: 'scroll-to', at: payload.at })
    })
    // Et klik på kode sker begge steder, så publikum ser det samme som dig.
    const clicking = listen<{ from: string; slide: string; id: string; x: number; y: number }>('code-input', ({ payload }) => {
      if (payload.from !== own && payload.slide === shown.current?.id) tellSlide(payload.slide, { offstage: 'code-do', id: payload.id, x: payload.x, y: payload.y })
    })
    const clips = listen<{ from: string; slide: string; index: number; playing: boolean; at: number }>('clip', ({ payload }) => {
      if (payload.from !== own && payload.slide === shown.current?.id) tellSlide(payload.slide, { offstage: 'clip-do', index: payload.index, playing: payload.playing, at: payload.at })
    })
    const status = listen<PrototypeStatus>('prototype', ({ payload }) => setPrototype(payload.state === 'closed' ? null : payload))
    const onKey = (e: KeyboardEvent) => {
      // En åben dialog klarer selv sine taster.
      if (document.querySelector('dialog[open]')) return
      if (isOpen.current) {
        // Alt andet end Esc og clickeren hører til prototypen.
        if (e.key === 'Escape') void closePrototype()
        else if (e.key === 'PageDown' || e.key === 'PageUp') press(e.key)
        else if (e.metaKey || (e.ctrlKey && !e.altKey)) return
        else sendInput({ type: 'key', key: e.key, code: e.code, shift: e.shiftKey, alt: e.altKey })
        return e.preventDefault()
      }
      if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey) return openPrototype()
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (local.current(e.key)) return e.preventDefault()
      if (scrolls.current && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        return tellSlide(scrolls.current, { offstage: 'scroll-by', by: e.key === 'ArrowDown' ? 1 : -1 })
      }
      if (press(e.key)) e.preventDefault()
    }
    const onMessage = (e: MessageEvent) => {
      const ours = [...document.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)
      if (ours && e.data?.offstage === 'prototype' && Number.isInteger(e.data.index)) openPrototype(e.data.index)
      if (ours && e.data?.offstage === 'key' && typeof e.data.key === 'string') {
        if (isOpen.current && e.data.key === 'Escape') void closePrototype()
        else if (e.data.key.toLowerCase() === 'p') openPrototype()
        else if (!local.current(e.data.key)) press(e.data.key)
      }
      if (ours && e.data?.offstage === 'code-input' && shown.current && Number.isFinite(e.data.x) && Number.isFinite(e.data.y)) {
        void emit('code-input', { from: own, slide: shown.current.id, id: String(e.data.id ?? ''), x: e.data.x, y: e.data.y })
      }
      if (ours && e.data?.offstage === 'clip' && shown.current && Number.isInteger(e.data.index) && Number.isFinite(e.data.at)) {
        void emit('clip', { from: own, slide: shown.current.id, index: e.data.index, playing: !!e.data.playing, at: e.data.at })
      }
      if (ours && e.data?.offstage === 'link') {
        const index = place.current.slides.findIndex((s) => s.id === e.data.slide)
        if (index >= 0) void act(`goto:${index}`)
        else if (/^https?:\/\//i.test(String(e.data.url ?? ''))) openPage(String(e.data.url))
      }
      if (ours && e.data?.offstage === 'own-go') {
        // En knap i oplægget selv førte til et andet af dets slides.
        const { slides, source } = place.current
        const index = slides.findIndex((s) => s.source === source && s.own?.at === e.data.at)
        if (index >= 0) void act(`goto:${index}`)
      }
      if (ours && e.data?.offstage === 'scroll' && scrolls.current && Number.isFinite(e.data.at)) {
        void emit('slide-scroll', { from: own, slide: scrolls.current, at: e.data.at })
      }
    }
    addEventListener('keydown', onKey)
    addEventListener('message', onMessage)
    return () => {
      void listening.then((off) => off())
      void scrolling.then((off) => off())
      void clicking.then((off) => off())
      void clips.then((off) => off())
      void status.then((off) => off())
      removeEventListener('keydown', onKey)
      removeEventListener('message', onMessage)
    }
  }, [])

  return { view, deck, received, prototype, openPrototype, overview, setOverview, zooming, setZooming, go }
}
