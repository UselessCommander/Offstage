import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Canvas, type CanvasApi, type CanvasKey, type CanvasState, type Clip } from './Canvas'
import { AiDialog } from './ai/AiDialog'
import { useAi } from './ai/useAi'
import { Avatars, CollabDialog } from './collab/CollabDialog'
import { useCollab } from './collab/useCollab'
import { accentFor, type Chart, chartHtml, chartInner, chartLabel, contrast, makeChart, readChart, renew } from './data/chart'
import { ChartSection } from './data/ChartSection'
import { DataPanel } from './data/DataPanel'
import type { Dataset, Question } from './data/survey'
import { useData } from './data/useData'
import { type Comment, countSteps, type Deck, editUrl, type Slide, slideUrl } from './deck'
import { Dialog } from './Dialog'
import { Displays } from './Displays'
import { ExportDialog } from './export/ExportDialog'
import { example } from './example'
import logo from './logo.svg'
import { Importer, type Input } from './import/Importer'
import { Elements } from './elements/Elements'
import { type Colors, tableHtml } from './elements/shapes'
import { Comments, openThreads } from './Comments'
import { HistoryDialog } from './HistoryDialog'
import { FindDialog } from './FindDialog'
import { LazyFrame } from './LazyFrame'
import { insertable, mediaHtml, mediaTypes } from './insert'
import { PhoneRemote } from './PhoneRemote'
import { Panel, type Tab } from './Panel'
import { PlayFrame } from './PlayFrame'
import { type Page, pictureHtml, prototypeHtml } from './prototype'
import { PrototypeDialog } from './PrototypeDialog'
import { StartPage } from './StartPage'
import { colorsIn } from './style/theme'
import { StylePanel } from './style/StylePanel'
import { SharedTextarea } from './SharedTextarea'
import { SlideFrame } from './SlideFrame'
import { SlideSettings } from './SlideSettings'
import { useDeck } from './useDeck'
import { UpdateDialog, useUpdate } from './useUpdate'
import { useFonts } from './useFonts'

type Opened = { deck: Deck; path: string | null }
type Modal =
  | { kind: 'paste' }
  | { kind: 'import'; input: Input }
  | { kind: 'export' }
  | { kind: 'update' }
  | { kind: 'find' }
  | { kind: 'phone' }
  | { kind: 'history' }
  | { kind: 'prototype'; current: Page | null }
  | { kind: 'displays' }
  | { kind: 'collab' }
  | { kind: 'ai' }
  | { kind: 'template' }
  | { kind: 'recovery' }
  | { kind: 'mirror' }
  | { kind: 'failed'; message: string }
  | { kind: 'unsaved'; proceed: () => void }

const blank = {
  source: {
    htmlAttrs: ' lang="da"',
    bodyAttrs: '',
    head: '<style>body{font-family:system-ui,sans-serif;background:#fff;color:#1b1f1d}section{padding:130px 150px}h1{font-size:130px;line-height:1.05;margin:0 0 50px}p{font-size:46px;line-height:1.45;margin:0}</style>',
    scripts: '',
  },
  html: '<section>\n  <h1>Overskrift</h1>\n  <p>Tekst</p>\n</section>',
}

const fileName = (path: string) => path.split(/[\\/]/).pop()!.replace(/\.deck$/i, '')

export function Editor() {
  const [message, setMessage] = useState('')
  const store = useDeck(setMessage)
  const { deck, ready, revision, dirty, replace, change, rewrite, undo, redo, canUndo, canRedo, sync, save } = store
  const [selected, setSelected] = useState('')
  const [view, setView] = useState<'start' | 'editor'>('start')
  /** Lige startet fra en skabelon. Uden ændringer er der intet at spørge om at gemme. */
  const [fresh, setFresh] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const [chosenMode, setMode] = useState<'edit' | 'play' | 'html'>('edit')
  const [canvasState, setCanvasState] = useState<CanvasState | null>(null)
  const canvas = useRef<CanvasApi>(null)
  const collab = useCollab({
    store,
    canvas,
    onJoined: (first) => {
      setPath(null)
      setSelected(first)
      setMode('edit')
      setView('editor')
      setFresh(false)
    },
    onMessage: setMessage,
  })
  // Ser du kun med, findes der ikke andet end visningen.
  const mode = collab.viewing ? 'play' : chosenMode
  const ai = useAi(store, () => slide?.id)
  // Værten henter skrifttyper for alle, så de ikke bliver hentet flere gange.
  useFonts(collab.status === 'guest' ? null : ready, rewrite, setMessage)
  const data = useData(setMessage)
  const updates = useUpdate()
  const [tab, setTab] = useState<Tab>('design')
  const [thread, setThread] = useState('')
  const clip = useRef<Clip | null>(null)
  /** Hvor der sidst blev klikket. Afgør, om Slet gælder slidet eller elementet. */
  const area = useRef<'list' | 'canvas'>('list')
  const [modal, setModal] = useState<Modal | null>(null)
  const [picking, setPicking] = useState(false)
  const closePicking = useCallback(() => setPicking(false), [])
  const [pasted, setPasted] = useState('')
  const [starting, setStarting] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const slides = deck?.slides ?? []
  // Sletter en anden det slide, du står på, bliver du samme sted i rækken.
  const lastIndex = useRef(0)
  const found = slides.findIndex((s) => s.id === selected)
  const index = Math.max(0, found >= 0 ? found : Math.min(lastIndex.current, slides.length - 1))
  lastIndex.current = index
  const slide: Slide | undefined = slides[index]

  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (e) {
      setMessage(String(e))
    }
  }, [])

  useEffect(() => {
    void attempt(async () => {
      replace(await invoke<Deck>('get_deck'), true)
      const report = await invoke<{ was_mirrored: boolean }>('display_report').catch(() => null)
      if (report?.was_mirrored) setModal({ kind: 'mirror' })
      else if (await invoke<boolean>('has_recovery')) setModal({ kind: 'recovery' })
      else openWaiting.current()
    })
  }, [attempt, replace])

  useEffect(() => {
    const listening = listen<number>('present-ended', (e) => {
      setDeckIndex.current(e.payload)
    })
    return () => void listening.then((off) => off())
  }, [])
  // En .deck-fil, der er dobbeltklikket på.
  const openWaiting = useRef(() => {})
  openWaiting.current = () => {
    if (modal) return
    void attempt(async () => {
      const file = await invoke<string | null>('file_waiting')
      if (!file) return
      if (collab.active) throw 'Stop samarbejdet, før du åbner en anden præsentation.'
      openPath(file)
    })
  }
  useEffect(() => {
    const listening = listen('file-waiting', () => openWaiting.current())
    return () => void listening.then((off) => off())
  }, [])
  // Var der en dialog åben, venter filen, til den er lukket.
  useEffect(() => { if (!modal && deck) openWaiting.current() }, [modal])
  const setDeckIndex = useRef((_: number) => {})
  setDeckIndex.current = (i) => setSelected(slides[i]?.id ?? '')

  useEffect(() => {
    if (deck) void getCurrentWindow().setTitle(view === 'start' ? 'Offstage' : `${deck.title} – Offstage`)
  }, [deck?.title, view])

  // Gemmer selv kort efter hver ændring: i filen, eller som sikkerhedskopi, hvis der ikke er en endnu.
  useEffect(() => {
    if (!deck || !dirty || !deck.slides.length) return
    const timer = setTimeout(() => attempt(() => save(path)), 1500)
    return () => clearTimeout(timer)
  }, [deck, dirty, path, save, attempt])

  const saveAs = () =>
    attempt(async () => {
      const chosen = await saveDialog({
        defaultPath: `${(deck?.title || 'Præsentation').replace(/[\\/:*?"<>|]/g, '-')}.deck`,
        filters: [{ name: 'Offstage', extensions: ['deck'] }],
      })
      if (!chosen) return
      if (deck?.title === 'Uden titel') change((d) => ({ ...d, title: fileName(chosen) }))
      await save(chosen)
      setPath(chosen)
    })
  const saveNow = () => (path ? attempt(() => save(path)) : saveAs())

  /** Uden fil findes arbejdet kun som sikkerhedskopi, og den bliver overskrevet. */
  const guarded = (proceed: () => void) => {
    if (slides.length && !path && !(fresh && !canUndo)) setModal({ kind: 'unsaved', proceed })
    else void attempt(async () => {
      if (dirty && path) await save(path)
      proceed()
    })
  }

  const createBlank = () =>
    guarded(() => attempt(async () => {
      const empty = await invoke<Deck>('new_deck')
      const [id, source] = await Promise.all([invoke<string>('create_id'), invoke<string>('create_id')])
      const deck: Deck = {
        ...empty,
        sources: { [source]: blank.source },
        slides: [{ id, source, notes: '', before: '', after: '', html: blank.html }],
      }
      await invoke('set_deck', { deck })
      load({ deck, path: null }, true)
    }))
  const fromTemplate = (card: { kind: string; id: string }) =>
    guarded(() => attempt(async () => load(await invoke<Opened>('template_use', { kind: card.kind, id: card.id }), true)))
  const saveTemplate = () =>
    attempt(async () => {
      await sync()
      await invoke('template_save', { title: templateName })
      setMessage(`"${templateName.trim()}" ligger nu under skabeloner på startsiden.`)
    })

  const load = (opened: Opened, isFresh = false) => {
    setView('editor')
    setMode('edit')
    setFresh(isFresh)
    replace(opened.deck, true)
    setPath(opened.path)
    setSelected(opened.deck.slides[0]?.id ?? '')
    setMessage('')
  }

  const openPath = (chosen: string) =>
    guarded(() => attempt(async () => load(await invoke<Opened>('open_deck', { path: chosen }))))
  const openFile = () =>
    !collab.active && attempt(async () => {
      const chosen = await open({ filters: [{ name: 'Offstage', extensions: ['deck'] }] })
      if (chosen) openPath(chosen)
    })

  const addImported = (added: Deck, warnings: string[]) => {
    change((d) => {
      const at = d.slides.length ? index + 1 : 0
      return {
        ...d,
        title: d.slides.length ? d.title : added.title,
        sources: { ...d.sources, ...added.sources },
        slides: [...d.slides.slice(0, at), ...added.slides, ...d.slides.slice(at)],
      }
    })
    setSelected(added.slides[0].id)
    setMessage(warnings.join(' '))
  }

  /** Fra startsiden bliver HTML til en ny præsentation. I editoren lægges det til den åbne. */
  const imported = (added: Deck, warnings: string[]) => {
    setModal(null)
    const place = async () => {
      if (view === 'start') {
        replace(await invoke<Deck>('new_deck'), true)
        setPath(null)
        setFresh(false)
      }
      await invoke('import_commit')
      addImported(added, warnings)
      setMode('edit')
      setView('editor')
    }
    if (view === 'start') guarded(() => attempt(place))
    else void attempt(place)
  }
  const closeImport = () => {
    setModal(null)
    void invoke('import_cancel')
  }
  const importFile = () =>
    attempt(async () => {
      const chosen = await open({ filters: [{ name: 'HTML', extensions: ['html', 'htm'] }] })
      if (chosen) setModal({ kind: 'import', input: { path: chosen } })
    })
  const importText = (html: string) => setModal({ kind: 'import', input: { html } })

  const addBlank = () =>
    attempt(async () => {
      const [id, sourceId] = await Promise.all([invoke<string>('create_id'), invoke<string>('create_id')])
      // Et nyt slide arver stilen fra det valgte.
      const like = slide
      const added: Slide = like
        ? { ...like, id, notes: '', html: blank.html, scroll: undefined, hidden: undefined, comments: undefined }
        : { id, source: sourceId, notes: '', before: '', after: '', html: blank.html }
      change((d) => ({
        ...d,
        sources: like ? d.sources : { ...d.sources, [sourceId]: blank.source },
        slides: [...d.slides.slice(0, index + 1), added, ...d.slides.slice(index + 1)],
      }))
      setSelected(id)
    })

  const duplicate = () =>
    attempt(async () => {
      const id = await invoke<string>('create_id')
      change((d) => ({ ...d, slides: d.slides.flatMap((s) => (s.id === slide?.id ? [s, { ...s, id, comments: undefined }] : [s])) }))
      setSelected(id)
    })

  const remove = () => {
    if (!slide) return
    setSelected((slides[index + 1] ?? slides[index - 1])?.id ?? '')
    change((d) => ({ ...d, slides: d.slides.filter((s) => s.id !== slide.id) }))
  }

  const move = (id: string, to: number) => {
    const from = slides.findIndex((s) => s.id === id)
    const target = from < to ? to - 1 : to
    if (from < 0 || target === from || target < 0 || target >= slides.length) return
    change((d) => {
      const rest = d.slides.filter((s) => s.id !== id)
      rest.splice(target, 0, d.slides[from])
      return { ...d, slides: rest }
    })
  }

  const edit = (part: Partial<Slide>, key: string) =>
    change((d) => ({ ...d, slides: d.slides.map((s) => (s.id === slide?.id ? { ...s, ...part } : s)) }), key && key + slide?.id)

  const addMedia = (path: string) => canvas.current?.send('insert', { html: mediaHtml(path) })
  const pickMedia = async () => {
    const chosen = await open({ filters: [{ name: 'Billeder og video', extensions: mediaTypes }] })
    return chosen && slide ? invoke<string>('add_media_file', { source: slide.source, path: chosen }) : null
  }
  const insertMedia = () => attempt(async () => {
    const path = await pickMedia()
    if (path) addMedia(path)
  })
  const replaceImage = () => attempt(async () => {
    const path = await pickMedia()
    if (path) canvas.current?.send('replaceImage', { src: path })
  })
  const dropFile = (name: string, bytes: ArrayBuffer) => attempt(async () => {
    if (!slide) return
    // Headers må kun være ASCII, og Rust bruger kun filtypen.
    const headers = { 'x-source': slide.source, 'x-name': `fil.${name.split('.').pop()?.replace(/[^a-z0-9]/gi, '')}` }
    addMedia(await invoke<string>('add_media', new Uint8Array(bytes), { headers }))
  })
  const paste = (html: string) => attempt(async () => {
    const from = html.match(/data-offstage="([\w-]+)"/)?.[1]
    if (slide && from && from !== slide.source) await invoke('share_assets', { from, to: slide.source })
    canvas.current?.send('insertClip', { html })
  })
  // ---------- Kommentarer ----------

  const editComments = (id: string, change: (comments: Comment[]) => Comment[]) =>
    store.change((d) => ({ ...d, slides: d.slides.map((s) => {
      if (s.id !== id) return s
      const next = change(s.comments ?? [])
      return { ...s, comments: next.length ? next : undefined }
    }) }))
  const addComment = (words: string, to?: string) => attempt(async () => {
    if (!slide) return
    const id = await invoke<string>('create_id')
    editComments(slide.id, (l) => [...l, { id, ...(to && { to }), author: collab.name.trim() || 'Gæst', text: words, at: Date.now() }])
    if (!to && canvasState?.info) canvas.current?.send('comment', { id })
    if (!to) setThread(id)
  })
  const threads = slide ? openThreads(slide) : []
  const threadIds = threads.map((t) => t.id).join(' ')
  const showThreads = () => canvas.current?.send('threads', { threads: threadIds.split(' ').filter(Boolean).map((id, i) => ({ id, number: i + 1 })) })
  useEffect(showThreads, [threadIds])
  const commentCount = slides.reduce((sum, s) => sum + openThreads(s).length, 0)

  // Når du ser med hos andre, følger du værten, til du selv vælger et slide.
  const [following, setFollowing] = useState(true)
  const leader = collab.viewing && following ? collab.people.find((p) => p.id === 0)?.slide : undefined
  useEffect(() => { if (leader) setSelected(leader) }, [leader])
  useEffect(() => { if (collab.viewing) setFollowing(true) }, [collab.viewing])

  // ---------- Diagrammer ----------

  const slideWidth = slide?.width ?? 1920
  const backdrop = canvasState?.background?.color || canvasState?.paper || '#ffffff'
  /** Farverne på slidet. Mangler der en tydelig, bruges den, som resten af præsentationens CSS har. */
  const colors = () => {
    const css = slide && deck ? deck.sources[slide.source].head.replace(/url\([^)]*\)/g, '').match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) ?? [] : []
    const long = css.map((c) => (c.length === 4 ? `#${[...c.slice(1)].map((x) => x + x).join('')}` : c).toLowerCase())
    return [canvasState?.palette ?? [], [...new Set(long)], deck ? colorsIn(deck).map((u) => u.hex) : []]
  }
  /** Nye former får slidets egne farver. */
  const elementColors = (): Colors => {
    const accent = accentFor(colors(), backdrop)
    const second = (canvasState?.palette ?? []).find((c) => c !== accent && c !== backdrop && contrast(c, backdrop) > 1.6) ?? accent
    return { accent, second, paper: backdrop, ink: contrast('#ffffff', backdrop) > contrast('#1b211f', backdrop) ? '#ffffff' : '#1b211f' }
  }
  const chartFor = (set: Dataset, q: Question) => makeChart(set.id, q, colors(), backdrop)
  const insertChart = (set: Dataset, q: Question) => {
    const scale = slideWidth / 1920
    insertHtml(chartHtml(chartFor(set, q), `position:absolute;margin:0;width:${Math.round(1240 * scale)}px;font-size:${Math.round(32 * scale)}px;line-height:1.35`))
  }
  /** Ét slide pr. spørgsmål, med samme baggrund og overskrift som det valgte slide. */
  const chartSlides = (set: Dataset, questions: Question[]) => attempt(async () => {
    if (!slide) return
    const scale = slideWidth / 1920
    const px = (n: number) => `${Math.round(n * scale)}px`
    const like = new DOMParser().parseFromString(slide.html, 'text/html').body
    const root = like.children.length === 1 ? like.children[0].cloneNode(false) as Element : null
    const heading = like.querySelector('h1, h2')?.cloneNode(false) as Element | undefined
    const made = await Promise.all(questions.map(async (q): Promise<Slide> => {
      const box = root?.cloneNode(false) as HTMLElement | undefined ?? document.createElement('section')
      const title = (heading?.cloneNode(false) ?? document.createElement('h2')) as HTMLElement
      title.textContent = q.title
      title.setAttribute('style', `position:absolute;margin:0;left:${px(130)};top:${px(90)};width:${px(1660)};font-size:${px(q.title.length > 70 ? 50 : 62)};line-height:1.12;text-align:left`)
      const c = chartFor(set, q)
      const chart: Chart = { ...c, view: { ...c.view, showTitle: false } }
      const holder = document.createElement('div')
      holder.innerHTML = chartHtml(chart, `position:absolute;margin:0;left:${px(130)};top:${px(290)};width:${px(1660)};font-size:${px(34)};line-height:1.35`)
      const el = holder.firstElementChild as HTMLElement
      // Mål højden her, så skriften passer til pladsen.
      holder.style.cssText = `position:fixed;left:-9999px;top:0;width:${px(1920)};visibility:hidden`
      document.body.append(holder)
      const room = 700 * scale
      // Få svar skal også fylde slidet, men teksten må ikke blive større end overskriften.
      let size = 34 * scale
      for (let i = 0; i < 4; i++) {
        size = Math.max(15 * scale, Math.min(50 * scale, size * Math.min(1.5, (room * 0.94) / el.getBoundingClientRect().height)))
        el.style.fontSize = `${Math.floor(size)}px`
      }
      while (size > 15 * scale && el.getBoundingClientRect().height > room) el.style.fontSize = `${Math.floor(size *= 0.95)}px`
      holder.remove()
      box.append(title, el)
      return { ...slide, id: await invoke<string>('create_id'), notes: '', scroll: undefined, hidden: undefined, comments: undefined, html: box.outerHTML }
    }))
    change((d) => ({ ...d, slides: [...d.slides.slice(0, index + 1), ...made, ...d.slides.slice(index + 1)] }))
    setSelected(made[0].id)
  })
  /** Nye svar: alle diagrammer fra datasættet får de nye tal og beholder udseendet. */
  const spreadData = (set: Dataset) => {
    const byKey = new Map(set.questions.flatMap((q) => [q, ...(q.parts ?? [])]).map((q) => [q.key, q]))
    let count = 0
    const renewed = (html: string) => {
      if (!html.includes('data-chart')) return html
      const body = new DOMParser().parseFromString(html, 'text/html').body
      let touched = false
      for (const el of body.querySelectorAll('[data-chart]')) {
        const old = readChart(el.getAttribute('data-chart'))
        const q = old?.set === set.id ? byKey.get(old.key) : undefined
        if (!old || !q) continue
        const next = renew(old, q)
        const json = JSON.stringify(next)
        if (json === el.getAttribute('data-chart')) continue
        el.setAttribute('data-chart', json)
        el.setAttribute('aria-label', chartLabel(next))
        el.innerHTML = chartInner(next)
        touched = true
        count++
      }
      return touched ? body.innerHTML : html
    }
    const now = store.now()
    if (!now) return
    const next = now.slides.map((s) => ({ ...s, html: renewed(s.html) }))
    if (count) store.changeOutside((d) => ({ ...d, slides: d.slides.map((s) => next.find((n) => n.id === s.id) ?? s) }))
    setMessage(count ? `Nye tal er hentet, og ${count === 1 ? '1 diagram' : `${count} diagrammer`} i præsentationen er opdateret.` : 'Nye tal er hentet. Der var ingen diagrammer i præsentationen, som skulle ændres.')
  }
  const importData = () => attempt(async () => {
    const updated = await data.importFile()
    if (updated) spreadData(updated)
  })
  const updateData = (set: Dataset, pick: boolean) => attempt(async () => {
    const updated = await data.update(set, pick)
    if (updated) spreadData(updated)
  })
  const chart = readChart(canvasState?.info?.chart)
  const setChart = (next: Chart) => canvas.current?.send('chart', { data: JSON.stringify(next), label: chartLabel(next), html: chartInner(next) })
  const chartSet = data.sets.find((s) => s.set.id === chart?.set)?.set
  const chartSection = chart && (
    <ChartSection
      chart={chart}
      known={!!chartSet && chartSet.questions.some((q) => q.key === chart.key || q.parts?.some((p) => p.key === chart.key))}
      onChange={setChart}
      onStandard={() => chartSet && attempt(() => data.change(chartSet, chart.key, (q) => ({ ...q, title: chart.title, view: chart.view })))}
    />
  )

  const selectedPrototype = (): Page | null => {
    const found = canvasState?.info?.prototype
    if (!found) return null
    const [width, height] = found.size.split('x').map(Number)
    return { url: found.url, width: width || 1440, height: height || 900 }
  }
  const setPrototype = (page: Page, image: string) =>
    canvas.current?.send('prototype', { url: page.url, size: `${page.width}x${page.height}`, html: image && pictureHtml(page, image) })
  const prototypeDone = (current: Page | null) => (page: Page, image: string, note: string) => {
    setModal(null)
    if (note) setMessage(note)
    if (current) setPrototype(page, image)
    else insertHtml(prototypeHtml(page, image))
  }
  const onPrototype = (what: 'edit' | 'picture' | 'try') => {
    const page = selectedPrototype()
    if (!page || !slide) return
    if (what === 'edit') setModal({ kind: 'prototype', current: page })
    else if (what === 'try') void attempt(() => invoke('prototype_try', { page }))
    else void attempt(async () => {
      setMessage('Tager et nyt billede af prototypen …')
      setPrototype(page, await invoke<string>('prototype_shoot', { page, source: slide.source }))
      setMessage('')
    })
  }
  const insert = (name: keyof typeof insertable) => {
    // Størrelserne er lavet til 1920. Slides med et mindre lærred skal have mindre ting.
    const { html, ...rest }: { html: string; edit?: boolean } = insertable[name]
    insertHtml(html, rest)
  }
  const insertHtml = (html: string, rest = {}, type = 'insert') => {
    canvas.current?.focus()
    const scale = (slide?.width ?? 1920) / 1920
    canvas.current?.send(type, { ...rest, html: html.replace(/([\d.]+)px/g, (_, n) => `${Math.round(Number(n) * scale)}px`) })
  }

  const present = async (single = false) => {
    if (!slides.length || starting) return
    setStarting(true)
    setModal(null)
    try {
      await sync()
      await invoke('present_start', { index, single, steps: slides.map(countSteps) })
    } catch (e) {
      setModal({ kind: 'failed', message: String(e) })
    }
    setStarting(false)
  }

  const onKey = useRef((_: KeyboardEvent) => {})
  onKey.current = (e) => {
    const inCanvas = mode === 'edit' && area.current === 'canvas' && !!canvasState?.info
    const run = (name: string) => canvas.current?.send('command', { name })
    if (modal) return
    if (view === 'start') {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void openFile()
      }
      return
    }
    const command = e.metaKey || e.ctrlKey
    const key0 = e.key.toLowerCase()
    if (collab.viewing && !['ArrowUp', 'ArrowDown'].includes(e.key) && !(command && key0 === 's')) return
    const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select')
    const key = e.key.toLowerCase()
    if (command && key === 's') void (e.shiftKey ? saveAs() : saveNow())
    else if (command && key === 'o') openFile()
    else if (command && key === 'f' && slides.length) setModal({ kind: 'find' })
    else if (command && key === 'z') (e.shiftKey ? redo : undo)()
    else if (command && key === 'y') redo()
    else if (e.key === 'F5' || (command && e.key === 'Enter')) void present()
    else if (typing) return
    else if (inCanvas && command && key === 'd') run('duplicate')
    else if (inCanvas && command && key === 'g') run(e.shiftKey ? 'ungroup' : 'group')
    else if (inCanvas && (e.key === 'Delete' || e.key === 'Backspace')) run('delete')
    else if (inCanvas && !e.altKey && e.key.startsWith('Arrow')) run(e.key.slice(5).toLowerCase())
    else if (e.altKey && e.key === 'ArrowUp' && slide) move(slide.id, index - 1)
    else if (e.altKey && e.key === 'ArrowDown' && slide) move(slide.id, index + 2)
    else if (e.key === 'ArrowUp' && slides[index - 1]) setSelected(slides[index - 1].id)
    else if (e.key === 'ArrowDown' && slides[index + 1]) setSelected(slides[index + 1].id)
    else if ((e.key === 'Delete' || e.key === 'Backspace') && area.current === 'list') remove()
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  // Laver en AI slides, mens du er på startsiden, skal du kunne se dem.
  useEffect(() => {
    if (ai.slides.length) setView('editor')
  }, [ai.slides])

  const canvasKey = (k: CanvasKey) =>
    onKey.current(new KeyboardEvent('keydown', { key: k.key, metaKey: k.meta, ctrlKey: k.ctrl, shiftKey: k.shift, altKey: k.alt }))

  useEffect(() => setCanvasState(null), [slide?.id, mode])
  useEffect(() => collab.look({ slide: slide?.id, x: undefined, y: undefined, paths: [] }), [slide?.id, mode, collab.look])

  useEffect(() => {
    document.querySelector('.thumb[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  if (!deck || !ready) return null
  const close = () => setModal(null)
  const shown = ready.slides.find((s) => s.id === slide?.id)
  const status = !slides.length ? '' : dirty ? 'Gemmer …' : path ? `Gemt i ${fileName(path)}` : 'Ikke gemt som fil endnu'

  return (
    <main className="editor">
      {message && (
        <p className="message" role="status">
          <span>{message}</span>
          <button className="quiet" onClick={() => setMessage('')}>Skjul</button>
        </p>
      )}
      {view === 'start' ? (
        <StartPage
          updates={updates}
          onUpdate={() => setModal({ kind: 'update' })}
          current={slides.length ? deck.title : null}
          onBack={() => setView('editor')}
          onBlank={createBlank}
          onTemplate={fromTemplate}
          onOpen={openPath}
          onOpenFile={openFile}
          onImport={importFile}
          onPaste={() => setModal({ kind: 'paste' })}
          onJoin={() => setModal({ kind: 'collab' })}
          onExample={() => importText(example)}
          onError={setMessage}
        />
      ) : <>
      <header className="bar">
        <button className="quiet home" onClick={() => setView('start')} disabled={collab.active} title="Startside">
          <img src={logo} alt="Startside" width={26} height={26} />
        </button>
        <input
          className="title"
          aria-label="Titel"
          value={deck.title}
          onChange={(e) => change((d) => ({ ...d, title: e.target.value }), 'title')}
        />
        <span className="muted status">{status}</span>
        <span className="spacer" />
        {updates.update && <button className="quiet new" onClick={() => setModal({ kind: 'update' })}>Ny version</button>}
        <button className="quiet" onClick={saveNow} disabled={!slides.length}>Gem</button>
        <button className="quiet" disabled={!slides.length} onClick={() => setModal({ kind: 'export' })}>Eksportér</button>
        <button className="quiet" onClick={undo} disabled={!canUndo}>Fortryd</button>
        <button className="quiet" onClick={redo} disabled={!canRedo}>Gentag</button>
        <Menu>
          <button disabled={!slides.length || collab.viewing} onClick={() => setModal({ kind: 'find' })}>Søg og erstat</button>
          <button disabled={!slides.length || collab.viewing} onClick={() => setModal({ kind: 'history' })}>Tidligere udgaver</button>
          <button disabled={!slides.length} onClick={() => { setTemplateName(deck.title); setModal({ kind: 'template' }) }}>Gem som skabelon</button>
          <button onClick={() => setModal({ kind: 'phone' })}>Mobil som fjernbetjening</button>
          <button onClick={() => setModal({ kind: 'displays' })}>Skærme</button>
        </Menu>
        <button className="quiet" aria-pressed={collab.active} onClick={() => setModal({ kind: 'collab' })}>Kollab</button>
        <button className={ai.working ? 'quiet working' : 'quiet'} aria-pressed={ai.on} onClick={() => setModal({ kind: 'ai' })}>AI</button>
        <button className="quiet" disabled={!slides.length || collab.viewing} aria-pressed={mode === 'edit' && tab === 'comments'} onClick={() => { setMode('edit'); setTab(mode === 'edit' && tab === 'comments' ? 'design' : 'comments') }}>Kommentarer{commentCount > 0 && ` ${commentCount}`}</button>
        <Avatars people={collab.people} />
        <button className="primary" onClick={() => present()} disabled={!slides.length || starting}>
          {starting ? 'Starter …' : 'Præsentér'}
        </button>
      </header>


      {!slide ? (
        <section className="empty">
          <img src={logo} alt="" width={72} height={72} />
          <h1>Start med din HTML</h1>
          <p>Hver &lt;section&gt; bliver til et slide. Talenoter kan ligge i &lt;aside class="notes"&gt;, eller du kan skrive dem her.</p>
          <div className="row">
            <button className="primary" onClick={importFile}>Vælg HTML-fil</button>
            <button onClick={() => setModal({ kind: 'paste' })}>Indsæt kode</button>
            <button onClick={addBlank}>Tomt slide</button>
            <button className="quiet" onClick={() => importText(example)}>Se et eksempel</button>
          </div>
        </section>
      ) : (
        <div className="work">
          <aside className="list" onPointerDown={() => { area.current = 'list' }}>
            <ol onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropAt(null)}>
              {slides.map((s, i) => {
                const still = ready.slides.find((r) => r.id === s.id)
                return (
                  <li
                    key={s.id}
                    draggable
                    className={dropAt === i ? 'drop-before' : dropAt === i + 1 && i === slides.length - 1 ? 'drop-after' : ''}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', s.id)
                      e.dataTransfer.effectAllowed = 'move'
                      setDragged(s.id)
                    }}
                    onDragEnd={() => { setDragged(null); setDropAt(null) }}
                    onDragOver={(e) => {
                      if (!dragged) return
                      e.preventDefault()
                      const box = e.currentTarget.getBoundingClientRect()
                      setDropAt(e.clientY < box.top + box.height / 2 ? i : i + 1)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (dragged && dropAt !== null) move(dragged, dropAt)
                      setDragged(null)
                      setDropAt(null)
                    }}
                  >
                    <button className="thumb" data-hidden={!!s.hidden} aria-current={s.id === slide.id} aria-label={`Slide ${i + 1}`} onClick={() => { setSelected(s.id); setFollowing(false) }}>
                      <span className="number">{i + 1}</span>
                      <span className="here">
                        {openThreads(s).length > 0 && <u title="Åbne kommentarer">{openThreads(s).length}</u>}
                        {ai.slides.includes(s.id) && <b>AI</b>}
                        {collab.people.filter((p) => p.slide === s.id).map((p) => <i key={p.id} style={{ background: p.color }} title={p.name} />)}
                      </span>
                      <span className="mini">
                        {still && <LazyFrame url={slideUrl(ready, still, true)} title={`Slide ${i + 1}`} />}
                        {s.hidden && <em>Skjult</em>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="add" hidden={collab.viewing}>
              <button onClick={importFile}>HTML-fil</button>
              <button onClick={() => setModal({ kind: 'paste' })}>Kode</button>
              <button onClick={addBlank}>Tomt</button>
            </div>
          </aside>

          <section className="center" onPointerDown={() => { area.current = 'canvas' }}>
            {collab.viewing && (
              <div className="tools viewing">
                <span>Du ser med. Du kan ikke ændre noget.</span>
                <span className="spacer" />
                {following ? <span className="muted">Følger værten</span> : <button onClick={() => setFollowing(true)}>Følg værten</button>}
              </div>
            )}
            <div className="tools" hidden={collab.viewing}>
              <div className="tabs">
                <button aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Redigér</button>
                <button aria-pressed={mode === 'play'} onClick={() => setMode('play')}>Afspil</button>
                <button aria-pressed={mode === 'html'} onClick={() => setMode('html')}>HTML</button>
              </div>
              {mode === 'edit' && (
                <div className="insert" role="group" aria-label="Indsæt">
                  <button onClick={() => insert('heading')}>Overskrift</button>
                  <button onClick={() => insert('body')}>Tekst</button>
                  <button onClick={insertMedia}>Billede</button>
                  <button onClick={() => setModal({ kind: 'prototype', current: null })}>Prototype</button>
                  <button onClick={() => setTab('data')}>Data</button>
                  <span className="picker">
                    <button aria-expanded={picking} onPointerDown={(e) => e.stopPropagation()} onClick={() => setPicking(!picking)}>Elementer</button>
                    {picking && <Elements colors={elementColors()} onClose={closePicking} onInsert={(html, many) => insertHtml(html, {}, many ? 'insertMany' : 'insert')} />}
                  </span>
                </div>
              )}
              <span className="spacer" />
              <button className="quiet" onClick={duplicate}>Dublér slide</button>
              <button className="quiet" onClick={remove}>Slet slide</button>
            </div>
            {mode === 'html' ? (
              <CodeEditor key={slide.id} value={slide.html} shared={collab.active} onChange={(html) => edit({ html }, 'html')} />
            ) : (
              <div className="stage">
                {shown && collab.viewing && <SlideFrame key={shown.id} url={slideUrl(ready, shown)} title="Valgt slide" />}
                {shown && mode === 'play' && !collab.viewing && <PlayFrame key={shown.id} deck={ready} slide={shown} />}
                {shown && mode === 'edit' && (
                  <Canvas
                    key={`${editUrl(ready, shown)} ${collab.active}`}
                    ref={canvas}
                    url={editUrl(ready, shown)}
                    html={slide.html}
                    source={slide.source}
                    revision={revision}
                    clip={clip}
                    onLoad={(first) => store.canvasLoad(slide.id, first)}
                    onLoaded={store.canvasLoaded}
                    onReady={() => { collab.showPeers(); showThreads() }}
                    onThread={(id) => { setThread(id); setTab('comments') }}
                    onCursor={collab.look}
                    onChange={(change) => store.canvasChange(slide.id, change)}
                    onState={(state) => {
                      if (state.info) area.current = 'canvas'
                      setCanvasState(state)
                      collab.look({ paths: state.selection })
                    }}
                    onKey={canvasKey}
                    onFile={dropFile}
                    onPaste={paste}
                    onTable={(rows) => insertHtml(tableHtml(rows, true, elementColors()))}
                    onFailed={setMessage}
                  />
                )}
              </div>
            )}
            <label className="notes">
              <span>Noter</span>
              <SharedTextarea key={slide.id} readOnly={collab.viewing} value={slide.notes} placeholder="Kun du ser dem, når du præsenterer" onChange={(notes) => edit({ notes }, 'notes')} />
            </label>
          </section>
          {collab.viewing && (
            <div className="panel-area"><aside className="panel"><Comments deck={deck} slide={slide} onElement={false} name={collab.name} setName={collab.setName} chosen={thread} readOnly
              onChoose={setThread} onAdd={() => {}} onChange={() => {}} onSlide={(id) => { setSelected(id); setFollowing(false) }} /></aside></div>
          )}
          {mode === 'edit' && canvasState && (
            <div className="panel-area" onPointerDown={() => { area.current = 'canvas' }}>
              <Panel state={canvasState} canvas={() => canvas.current} onReplaceImage={replaceImage} onPrototype={onPrototype}
                tab={tab} setTab={setTab} chart={chartSection}
                comments={<Comments deck={deck} slide={slide} onElement={!!canvasState.info} name={collab.name} setName={collab.setName} chosen={thread} readOnly={false}
                  onChoose={(id) => { if (id !== thread) canvas.current?.send('findThread', { id }); setThread(id) }}
                  onAdd={addComment} onChange={(c) => editComments(slide.id, c)} onSlide={setSelected} />}
                style={<StylePanel deck={deck} paper={canvasState.paper} onChange={store.changeOutside} />}
                slide={<SlideSettings deck={deck} slide={slide} index={index} onSlide={(part) => edit(part, '')} onDeck={change} />}
                data={<DataPanel data={data} deck={deck} onInsert={insertChart} onSlides={chartSlides} onImport={importData} onUpdate={updateData} onSpread={spreadData} />} />
            </div>
          )}
        </div>
      )}

      </>}

      {modal?.kind === 'template' && (
        <Dialog title="Gem som skabelon" onClose={close}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); if (templateName.trim()) { close(); void saveTemplate() } }}>
            <label className="stack">
              <span>Navn</span>
              <input className="name" value={templateName} maxLength={60} onChange={(e) => setTemplateName(e.target.value)} />
            </label>
            <p className="muted">Alle slides, billeder, skrifttyper og noter kommer med. Findes navnet allerede, bliver den gamle skabelon erstattet.</p>
            <div className="row"><button className="primary" disabled={!templateName.trim()}>Gem skabelon</button></div>
          </form>
        </Dialog>
      )}
      {modal?.kind === 'paste' && (
        <Dialog title="Indsæt HTML" onClose={close}>
          <textarea className="code" aria-label="HTML-kode" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!pasted.trim()} onClick={() => { importText(pasted); setPasted('') }}>Lav slides</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'import' && (
        <Importer input={modal.input} onDone={imported} onClose={closeImport} onFailed={(m) => { closeImport(); setMessage(m) }} />
      )}
      {modal?.kind === 'update' && updates.update && (
        <UpdateDialog update={updates.update} current={updates.version} onClose={close} prepare={async () => {
          if (collab.active) throw 'Stop samarbejdet, før du opdaterer.'
          if (slides.length && !fresh || dirty) await save(path)
        }} />
      )}
      {modal?.kind === 'find' && (
        <FindDialog deck={deck} onGo={setSelected} onReplace={store.changeOutside} onClose={close} />
      )}
      {modal?.kind === 'history' && (
        <HistoryDialog path={path} sync={sync} onClose={close} onRestore={(old, when) => {
          close()
          store.changeOutside((d) => ({ ...old, version: d.version }))
          setSelected((id) => (old.slides.some((s) => s.id === id) ? id : old.slides[0]?.id ?? ''))
          setMessage(`Du er tilbage ved udgaven fra ${when}. Fortryd bringer det andet tilbage.`)
        }} />
      )}
      {modal?.kind === 'export' && (
        <ExportDialog deck={deck} index={index} sync={sync} onClose={close} onDone={(m) => { close(); setMessage(m) }} />
      )}
      {data.choice && (
        <Dialog title="Hvilket ark har svarene?" onClose={() => data.setChoice(null)}>
          <div className="stack">
            {data.choice.names.map((name) => (
              <button key={name} onClick={() => attempt(async () => {
                const { book } = data.choice!
                const known = data.sets.find((s) => s.set.path === book.path && s.set.sheet === name)?.set ?? null
                const updated = await data.take(book, name, known)
                if (updated) spreadData(updated)
              })}>{name}</button>
            ))}
          </div>
        </Dialog>
      )}
      {modal?.kind === 'prototype' && slide && (
        <PrototypeDialog source={slide.source} current={modal.current} onClose={close} onDone={prototypeDone(modal.current)} />
      )}
      {modal?.kind === 'collab' && (
        <Dialog title="Arbejd sammen" onClose={close}>
          <CollabDialog collab={collab} empty={!slides.length} guarded={(proceed) => guarded(() => { setModal({ kind: 'collab' }); proceed() })} onDone={close} />
        </Dialog>
      )}
      {modal?.kind === 'ai' && <Dialog title="Lad en AI hjælpe" onClose={close}><AiDialog ai={ai} /></Dialog>}
      {modal?.kind === 'phone' && <Dialog title="Mobilen som fjernbetjening" onClose={close}><PhoneRemote /></Dialog>}
      {modal?.kind === 'displays' && <Dialog title="Skærme" onClose={close}><Displays /></Dialog>}
      {modal?.kind === 'recovery' && (
        <Dialog title="Du har en præsentation, der ikke blev gemt" onClose={close}>
          <p>Vil du fortsætte, hvor du slap?</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void attempt(async () => load(await invoke<Opened>('open_recovery'))) }}>Fortsæt</button>
            <button onClick={() => { close(); void attempt(() => invoke('new_deck')) }}>Slet den</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'mirror' && (
        <Dialog title="Skærmene er stadig udvidet" onClose={close}>
          <p>Offstage lukkede uventet midt i en præsentation. Før det var skærmene dubleret.</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void attempt(() => invoke('display_action', { action: 'mirror' })) }}>Dublér igen</button>
            <button onClick={() => { close(); void attempt(() => invoke('display_action', { action: 'forget' })) }}>Behold udvidet</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'failed' && (
        <Dialog title="Kunne ikke starte på den eksterne skærm" onClose={close}>
          <p>{modal.message}</p>
          <p>Du kan vise slides uden noter på denne skærm. Tryk N undervejs for at slå noterne til.</p>
          <div className="row">
            <button className="primary" onClick={() => present()}>Prøv igen</button>
            <button onClick={() => present(true)}>Vis på én skærm</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'unsaved' && (
        <Dialog title="Gem præsentationen først?" onClose={close}>
          <p>Den er ikke gemt som fil og forsvinder, når du går videre.</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void saveAs() }}>Gem som fil</button>
            <button onClick={() => { const { proceed } = modal; close(); proceed() }}>Fortsæt uden at gemme</button>
          </div>
        </Dialog>
      )}
    </main>
  )
}

/**
 * Under et samarbejde bliver koden først delt, når du forlader feltet.
 * Halvfærdige tags ville ellers blive rettet, mens du skriver dem.
 */
function CodeEditor({ value, shared, onChange }: { value: string; shared: boolean; onChange: (html: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <textarea
      className="code"
      aria-label="HTML"
      spellCheck={false}
      value={draft ?? value}
      onChange={(e) => (shared ? setDraft(e.target.value) : onChange(e.target.value))}
      onBlur={() => {
        if (draft !== null && draft !== value) onChange(draft)
        setDraft(null)
      }}
    />
  )
}

/** Det, der ikke bruges hele tiden. */
function Menu({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const away = (e: Event) => { if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false }
    const blur = () => { if (box.current) box.current.open = false }
    addEventListener('pointerdown', away)
    addEventListener('blur', blur)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('blur', blur)
    }
  }, [])
  return (
    <details className="menu" ref={box} onClick={(e) => { if ((e.target as Element).closest('button')) box.current!.open = false }}>
      <summary>Mere</summary>
      <div>{children}</div>
    </details>
  )
}
