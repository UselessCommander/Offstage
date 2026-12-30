import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, type CodeError, type CanvasApi, type CanvasKey, type CanvasState, type Clip } from './Canvas'
import { AiPanel } from './ai/AiPanel'
import { useAi } from './ai/useAi'
import { Avatars, CollabDialog } from './collab/CollabDialog'
import { useCollab } from './collab/useCollab'
import { accentFor, type Chart, chartHtml, chartInner, chartLabel, contrast, makeChart, readChart, renew } from './data/chart'
import { ChartSection } from './data/ChartSection'
import { DataPanel } from './data/DataPanel'
import type { Dataset, Question } from './data/survey'
import { useData } from './data/useData'
import { CodeDialog } from './code/CodeDialog'
import { CodePanel } from './code/CodePanel'
import { codeHtml, type CodeSize } from './code/examples'
import { useSnippets } from './code/useSnippets'
import { ElementCode } from './code/ElementCode'
import { varsOf } from './code/look'
import { approve, codesIn, unknownIn } from './code/trust'
import { type Code, type Comment, countSteps, type Deck, editUrl, hasCodes, sentLooks, type Slide, slideUrl, footOf } from './deck'
import { Dialog } from './Dialog'
import { Displays } from './Displays'
import { ExportDialog } from './export/ExportDialog'
import { example } from './example'
import { Importer, type Input } from './import/Importer'
import { Elements } from './elements/Elements'
import { type Colors, tableHtml } from './elements/shapes'
import { Comments, openThreads } from './Comments'
import { HistoryDialog } from './HistoryDialog'
import { FindDialog } from './FindDialog'
import { LazyFrame } from './LazyFrame'
import { audioTypes, insertable, mediaHtml, mediaTypes } from './insert'
import { PhoneRemote } from './PhoneRemote'
import { Panel } from './Panel'
import { layoutHtml, type SlideLayout, SLIDE_LAYOUTS } from './layouts'
import { LayoutCards } from './ui/LayoutCards'
import { LinkField } from './LinkField'
import { Safe } from './ui/Safe'
import { isInsert, Rail, type Side, SIDES } from './Rail'
import { InsertPanel, LayersPanel, MediaPanel, TextPanel } from './SidePanels'
import { Icon, type IconName, shortcut, Tool } from './ui/Icon'
import { ContextMenu, type Item, Menu } from './ui/Menu'
import { PlayFrame } from './PlayFrame'
import { type Page, pictureHtml, prototypeHtml } from './prototype'
import { PrototypeDialog } from './PrototypeDialog'
import { StartPage } from './StartPage'
import { colorsIn } from './style/theme'
import { StylePanel } from './style/StylePanel'
import { RehearsalDialog } from './RehearsalDialog'
import { keepRun, type Rehearsed } from './rehearsal'
import { SharedTextarea } from './SharedTextarea'
import { checkWords, onLearned, useSpellItems } from './spelling'
import { SlideFrame } from './SlideFrame'
import { MARGIN, SlideSettings } from './SlideSettings'
import { useDeck } from './useDeck'
import { type Resumed, UpdateDialog, useUpdate } from './useUpdate'
import { useFonts } from './useFonts'

type Opened = { deck: Deck; path: string | null }
type Modal =
  | { kind: 'paste' }
  | { kind: 'import'; input: Input }
  | { kind: 'export' }
  | { kind: 'update' }
  | { kind: 'find' }
  | { kind: 'phone' }
  | { kind: 'rehearsal' }
  | { kind: 'history' }
  | { kind: 'prototype'; current: Page | null }
  | { kind: 'displays' }
  | { kind: 'collab' }
  | { kind: 'template' }
  | { kind: 'recovery' }
  | { kind: 'mirror' }
  | { kind: 'code'; id: string }
  | { kind: 'code-ask' }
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
  /** En ny præsentation: der er ikke sagt ja til dens kode endnu. */
  const forget = useRef(() => {})
  const collab = useCollab({
    store,
    canvas,
    onJoined: (first) => {
      forget.current()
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
  const snippets = useSnippets(setMessage)
  const [side, setSide] = useState<Side | null>('slides')
  /** Alt andet end slides, kommentarer og AI arbejder på lærredet. */
  const openSide = (next: Side | null) => {
    setSide(next)
    if (next && !['slides', 'comments', 'ai'].includes(next)) setMode('edit')
  }
  /** Zoom på slidet. 0 er, så det lige passer i vinduet. */
  const [zoom, setZoom] = useState(0)
  const [shownScale, setShownScale] = useState(0)
  const [spelling, setSpellingNow] = useState(() => { try { return localStorage.getItem('spelling') !== 'off' } catch { return true } })
  const setSpelling = (on: boolean) => {
    setSpellingNow(on)
    canvas.current?.send('spelling', { on })
    try { localStorage.setItem('spelling', on ? 'on' : 'off') } catch { /* gælder så kun nu */ }
  }
  const [thread, setThread] = useState('')
  const clip = useRef<Clip | null>(null)
  /** Udseendet fra Kopiér udseende. */
  const [look, setLook] = useState<Record<string, string> | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; on: 'canvas' | 'slide'; word?: string; only?: boolean } | null>(null)
  /** Hvor der sidst blev klikket. Afgør, om Slet gælder slidet eller elementet. */
  const area = useRef<'list' | 'canvas'>('list')
  const spellItems = useSpellItems(menu?.word ?? '', (to) => { canvas.current?.send('fixWord', { to }); canvas.current?.focus() }, (e) => setMessage(e))
  useEffect(() => onLearned((words) => { void checkWords(words).then((wrong) => canvas.current?.send('spelled', { words, wrong })) }), [])
  const [modal, setModal] = useState<Modal | null>(null)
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
      const resumed = await invoke<Resumed | null>('update_resume').catch(() => null)
      if (resumed && await resume.current(resumed)) return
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

  /** Efter en opdatering åbner den samme præsentation på samme slide. */
  const resume = useRef(async (_: Resumed) => false)
  resume.current = async ({ path, slide, editing, version, updated }) => {
    const said = updated ? `Offstage er opdateret til ${version}.` : 'Opdateringen blev ikke gennemført. Prøv igen fra startsiden.'
    if (editing) {
      const opened = path
        ? await invoke<Opened>('open_deck', { path }).catch(() => null)
        : await invoke<boolean>('has_recovery') ? await invoke<Opened>('open_recovery').catch(() => null) : null
      if (opened) {
        load(opened)
        if (opened.deck.slides.some((s) => s.id === slide)) setSelected(slide)
        setMessage(said)
        return true
      }
    }
    setMessage(said)
    return false
  }
  const load = (opened: Opened, isFresh = false) => {
    setView('editor')
    setMode('edit')
    setFresh(isFresh)
    replace(opened.deck, true)
    trusted.current = false
    asked.current = false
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

  /** Et nyt slide arver stilen fra det valgte. */
  const addSlide = (layout: SlideLayout) =>
    attempt(async () => {
      const [id, sourceId] = await Promise.all([invoke<string>('create_id'), invoke<string>('create_id')])
      const like = slide
      const html = layoutHtml(layout, like)
      const added: Slide = like
        ? { ...like, id, notes: '', html, scroll: undefined, hidden: undefined, comments: undefined, codes: undefined }
        : { id, source: sourceId, notes: '', before: '', after: '', html }
      const at = like ? Math.max(...chosen.map((c) => slides.findIndex((s) => s.id === c))) + 1 : 0
      change((d) => ({
        ...d,
        sources: like ? d.sources : { ...d.sources, [sourceId]: blank.source },
        slides: [...d.slides.slice(0, at), added, ...d.slides.slice(at)],
      }))
      pickSlide(id)
    })

  // ---------- Et eller flere slides ----------

  /** Ét slide er altid åbent. Med Shift og Ctrl kan flere være valgt sammen med det. */
  const [marked, setMarked] = useState<string[]>([])
  const chosen = slide ? slides.filter((s) => s.id === slide.id || (marked.includes(slide.id) && marked.includes(s.id))).map((s) => s.id) : []
  const many = chosen.length > 1
  const pickSlide = (id: string) => { setMarked([]); setSelected(id); setFollowing(false) }
  const clickSlide = (id: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (viewing || !slide) return pickSlide(id)
    if (e.shiftKey) {
      const [from, to] = [index, slides.findIndex((s) => s.id === id)].sort((x, y) => x - y)
      // Det åbne slide bliver stående, så næste Shift-klik regner derfra.
      return setMarked(slides.slice(from, to + 1).map((s) => s.id))
    }
    if (e.metaKey || e.ctrlKey) {
      if (!chosen.includes(id)) { setMarked([...chosen, id]); return setSelected(id) }
      if (!many) return
      const rest = chosen.filter((c) => c !== id)
      setMarked(rest)
      if (id === slide.id) setSelected(rest.at(-1)!)
      return
    }
    pickSlide(id)
  }
  const duplicate = () =>
    attempt(async () => {
      const ids = new Map(await Promise.all(chosen.map(async (id) => [id, await invoke<string>('create_id')] as const)))
      const last = chosen.at(-1)
      change((d) => {
        const copies = d.slides.filter((s) => ids.has(s.id)).map((s) => ({ ...s, id: ids.get(s.id)!, comments: undefined }))
        return { ...d, slides: d.slides.flatMap((s) => (s.id === last ? [s, ...copies] : [s])) }
      })
      setMarked(many ? [...ids.values()] : [])
      if (last) setSelected(ids.get(many ? chosen[0] : last)!)
    })
  const remove = () => {
    if (!slide) return
    const gone = new Set(chosen)
    const after = slides.slice(index).find((s) => !gone.has(s.id)) ?? slides.slice(0, index).filter((s) => !gone.has(s.id)).at(-1)
    pickSlide(after?.id ?? '')
    change((d) => ({ ...d, slides: d.slides.filter((s) => !gone.has(s.id)) }))
  }
  /** Flytter slides hen foran nummer `to`. De beholder deres indbyrdes rækkefølge. */
  const move = (ids: string[], to: number) => {
    const moving = new Set(ids)
    const before = slides[to]?.id
    const target = before && moving.has(before) ? slides.slice(to).find((s) => !moving.has(s.id))?.id : before
    const rest = slides.filter((s) => !moving.has(s.id))
    const at = target ? rest.findIndex((s) => s.id === target) : rest.length
    const next = [...rest.slice(0, at), ...slides.filter((s) => moving.has(s.id)), ...rest.slice(at)]
    if (next.every((s, i) => s.id === slides[i].id)) return
    const order = new Map(next.map((s, i) => [s.id, i]))
    change((d) => ({ ...d, slides: [...d.slides].sort((x, y) => (order.get(x.id) ?? 1e9) - (order.get(y.id) ?? 1e9)) }))
  }
  const moveUp = () => move(chosen, Math.max(0, slides.findIndex((s) => s.id === chosen[0]) - 1))
  const moveDown = () => move(chosen, Math.min(slides.length, slides.findIndex((s) => s.id === chosen.at(-1)) + 2))
  const hide = () => {
    const hidden = slide?.hidden ? undefined : true
    change((d) => ({ ...d, slides: d.slides.map((s) => (chosen.includes(s.id) ? { ...s, hidden } : s)) }))
  }
  /** Kopierede slides kan også sættes ind i en anden præsentation. */
  const [slidesCopied, setSlidesCopied] = useState(0)
  const copySlides = () => attempt(async () => {
    await sync()
    setSlidesCopied(await invoke<number>('slides_copy', { ids: chosen }))
  })
  const pasteSlides = () => attempt(async () => {
    const found = await invoke<Deck | null>('slides_paste')
    if (!found?.slides.length) return
    const last = chosen.at(-1)
    change((d) => {
      const at = d.slides.findIndex((s) => s.id === last) + 1
      return { ...d, sources: { ...found.sources, ...d.sources }, slides: [...d.slides.slice(0, at), ...found.slides, ...d.slides.slice(at)] }
    })
    setMarked(found.slides.length > 1 ? found.slides.map((s) => s.id) : [])
    setSelected(found.slides[0].id)
  })

  const edit = (part: Partial<Slide>, key: string) =>
    change((d) => ({ ...d, slides: d.slides.map((s) => (s.id === slide?.id ? { ...s, ...part } : s)) }), key && key + slide?.id)

  const addMedia = (path: string) => canvas.current?.send('insert', { html: mediaHtml(path) })
  const pickMedia = async (sound = false) => {
    const chosen = await open({ filters: [sound ? { name: 'Lyd', extensions: audioTypes } : { name: 'Billeder og video', extensions: mediaTypes.filter((t) => !audioTypes.includes(t)) }] })
    return chosen && slide ? invoke<string>('add_media_file', { source: slide.source, path: chosen }) : null
  }
  const insertMedia = (sound = false) => attempt(async () => {
    const path = await pickMedia(sound)
    if (path) addMedia(path)
  })
  const replaceImage = () => attempt(async () => {
    const path = await pickMedia(canvasState?.info?.kind === 'audio')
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
  /** Kopiér fra menuen. Kan computerens udklipsholder ikke bruges, virker det stadig inde i Offstage. */
  const copied = async (html: string, text: string) => {
    const system = await invoke('clipboard_write', { html, text }).then(() => true, () => false)
    clip.current = { html, system }
    canvas.current?.send('clip', { clip: clip.current })
  }
  const pasteNow = () => attempt(async () => {
    canvas.current?.focus()
    if (clip.current && !clip.current.system) return void paste(clip.current.html)
    const found = await invoke<{ html: string; text: string; files: string[]; image: string }>('clipboard_read')
    if (!slide) return
    const media = found.files.filter((f) => mediaTypes.includes(f.split('.').pop()?.toLowerCase() ?? ''))
    if (found.html.includes('data-offstage')) return void paste(found.html)
    if (media.length) for (const path of media.slice(0, 20)) addMedia(await invoke<string>('add_media_file', { source: slide.source, path }))
    else if (found.image) await dropFile('billede.png', Uint8Array.from(atob(found.image), (c) => c.charCodeAt(0)).buffer)
    else canvas.current?.send('put', { html: found.html, plain: found.text })
  })
  // ---------- Kode ----------

  const [codeErrors, setCodeErrors] = useState<Record<string, CodeError>>({})
  /** Kode, som ikke er skrevet eller godkendt på den her computer. */
  const unknown = useMemo(() => unknownIn(deck), [deck])
  /** Der er sagt ja til præsentationen. Det gælder også det, andre retter i den under samarbejdet. */
  const trusted = useRef(false)
  const asked = useRef(false)
  forget.current = () => { trusted.current = false; asked.current = false }
  const codeOn = !unknown.length || trusted.current
  const codeVars = useMemo(() => (deck && (side === 'code' || hasCodes(deck)) ? varsOf(deck) : ''), [deck, side])
  useEffect(() => { if (unknown.length && trusted.current) approve(unknown) }, [unknown])
  // Lige åbnet: Rust har præsentationen, men ikke dens farver og svaret på, om koden må køre.
  const bare = !!deck && ready === deck && hasCodes(deck) && !sentLooks.has(deck)
  useEffect(() => store.allowCode(codeOn), [codeOn, bare, store.allowCode])
  useEffect(() => {
    if (!unknown.length || trusted.current || asked.current || view !== 'editor' || modal) return
    asked.current = true
    setModal({ kind: 'code-ask' })
  }, [unknown, view, modal])
  const allowCode = () => {
    trusted.current = true
    approve(codesIn(deck))
    store.allowCode(true)
    setCodeAllowed((n) => n + 1)
  }
  const [codeAllowed, setCodeAllowed] = useState(0)
  const codes = slide?.codes
  const showCodes = (first = false) => canvas.current?.send('codes', { codes: codes ?? {}, vars: codeVars, run: codeOn, first })
  useEffect(() => showCodes(), [codes, codeVars, codeOn, codeAllowed])
  /** Den isolerede side, som kode i editoren kører i. */
  const codeHost = ready && slide ? `${editUrl(ready, slide).replace('&edit', '')}&code` : ''
  const newCode = (code: Code & CodeSize, openIt: boolean) => attempt(async () => {
    if (!slide) return
    const id = (await invoke<string>('create_id')).slice(0, 12)
    const { html, css, js } = code
    store.setCode(slide.id, id, { html, css, js }, `canvas-copy${slide.id}`)
    canvas.current?.send('codes', { codes: { ...codes, [id]: { html, css, js } }, vars: codeVars || varsOf(deck!), run: codeOn, first: true })
    insertHtml(codeHtml(id, code))
    if (openIt) setModal({ kind: 'code', id })
  })
  /** Koden på det valgte element. Den får først en plads på elementet, når der bliver skrevet noget. */
  const setElementCode = (code: Code | null) => {
    const el = canvasState?.info
    if (!slide || !el) return
    const known = !!el.code && !!slide.codes?.[el.code]
    const id = known ? el.code : (madeCode.current?.path === el.path && madeCode.current.slide === slide.id ? madeCode.current.id : Math.random().toString(36).slice(2, 12))
    if (!known && code) madeCode.current = { slide: slide.id, path: el.path, id }
    const old = slide.codes?.[id]
    store.setCode(slide.id, id, code, code && old ? `code${id}` : `canvas-copy${slide.id}`)
    if (!code) madeCode.current = null
    if (!code || !known || (old?.start ?? '') !== (code.start ?? '')) canvas.current?.send('giveCode', { path: el.path, id: code ? id : '', start: code?.start ?? '' })
    setPlayError(null)
  }
  const madeCode = useRef<{ slide: string; path: string; id: string } | null>(null)
  /** Afspil viser det rigtige slide oven på lærredet, så intet af det, koden gør, kan blive gemt. */
  const [playCode, setPlayCode] = useState<{ id: string; url: string } | null>(null)
  const [playError, setPlayError] = useState<(CodeError & { id: string }) | null>(null)
  const playElement = (id: string) => {
    if (playCode) return setPlayCode(null)
    void attempt(async () => {
      if (!slide || !deck) return
      setPlayError(null)
      await sync()
      const now = store.now()
      const fresh = now?.slides.find((s) => s.id === slide.id)
      if (now && fresh) setPlayCode({ id, url: `${slideUrl(now, fresh)}&only=${id}&t=${Date.now()}` })
    })
  }
  useEffect(() => setPlayCode(null), [slide?.id, mode, canvasState?.info?.path, slide?.html, slide?.codes])
  useEffect(() => {
    if (!playCode) return
    const failed = (e: MessageEvent) => {
      if (e.data?.offstage !== 'code-fail' || e.data.id !== playCode.id) return
      setPlayError({ id: playCode.id, message: String(e.data.message), line: Number(e.data.line) || 0 })
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlayCode(null) }
    addEventListener('message', failed)
    addEventListener('keydown', key)
    return () => { removeEventListener('message', failed); removeEventListener('keydown', key) }
  }, [playCode])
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
  const foot = deck && slide ? footOf(deck, slide) : null
  const footKey = JSON.stringify(foot)
  const showFoot = () => canvas.current?.send('foot', { foot })
  useEffect(showFoot, [footKey])
  const toggleFooter = (on: boolean) => change((d) => ({ ...d, footer: on ? d.footer ?? { text: '', number: true, date: false, skip: true } : undefined }))
  const margin = deck?.margin?.on ? deck.margin : null
  const showMargin = () => canvas.current?.send('margin', { margin: margin && { x: margin.x, y: margin.y } })
  useEffect(showMargin, [margin?.x, margin?.y])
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
      return { ...slide, id: await invoke<string>('create_id'), notes: '', scroll: undefined, hidden: undefined, comments: undefined, codes: undefined, html: box.outerHTML }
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

  /** Slidene, som de var, da øvelsen begyndte. */
  const rehearsing = useRef<Deck['slides']>([])
  const rehearsed = useRef((_: Rehearsed) => {})
  rehearsed.current = (result) => {
    // Blev der sat minutter på undervejs, gælder de også bagefter.
    if (result.minutes && !deck?.minutes) change((d) => ({ ...d, minutes: result.minutes! }), 'minutes')
    if (keepRun(result, rehearsing.current)) setModal({ kind: 'rehearsal' })
  }
  useEffect(() => {
    const listening = listen<Rehearsed>('rehearsed', (e) => rehearsed.current(e.payload))
    return () => void listening.then((off) => off())
  }, [])
  const present = async (single = false, from = index, rehearse = false) => {
    if (!slides.length || starting) return
    setStarting(true)
    setModal(null)
    try {
      await sync()
      if (rehearse) rehearsing.current = slides
      await invoke('present_start', { index: from, single, rehearse, steps: slides.map(countSteps) })
    } catch (e) {
      setModal({ kind: 'failed', message: String(e) })
    }
    setStarting(false)
  }

  const onKey = useRef((_: KeyboardEvent) => {})
  onKey.current = (e) => {
    const inCanvas = mode === 'edit' && area.current === 'canvas' && !!canvasState?.info
    const inList = area.current === 'list' && side === 'slides' && !collab.viewing && !!slide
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
    else if (inCanvas && command && key === 'l') run(e.shiftKey ? 'lockAll' : 'lock')
    else if (inCanvas && (e.key === 'Delete' || e.key === 'Backspace')) run('delete')
    else if (inCanvas && !e.altKey && e.key.startsWith('Arrow')) run(e.key.slice(5).toLowerCase())
    else if (command && key === 'k' && mode === 'edit' && canvasState?.info) dispatchEvent(new Event('offstage-link'))
    else if (command && mode === 'edit' && ['+', '='].includes(e.key)) canvas.current?.zoomBy(1.25)
    else if (command && mode === 'edit' && e.key === '-') canvas.current?.zoomBy(0.8)
    else if (command && mode === 'edit' && e.key === '0') setZoom(0)
    else if (command && mode === 'edit' && e.key === '1') canvas.current?.zoomTo(1)
    else if (inList && command && key === 'a') setMarked(slides.map((s) => s.id))
    else if (inList && command && key === 'c') void copySlides()
    else if (inList && command && key === 'x') void copySlides().then(remove)
    else if (inList && command && key === 'v') void pasteSlides()
    else if (inList && command && key === 'd') void duplicate()
    else if (e.altKey && e.key === 'ArrowUp' && slide) moveUp()
    else if (e.altKey && e.key === 'ArrowDown' && slide) moveDown()
    else if (e.key === 'Escape' && many) setMarked([])
    else if (e.key === 'ArrowUp' && slides[index - 1]) pickSlide(slides[index - 1].id)
    else if (e.key === 'ArrowDown' && slides[index + 1]) pickSlide(slides[index + 1].id)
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
  }, [selected, side])

  if (!deck || !ready) return null
  const close = () => setModal(null)
  const shown = ready.slides.find((s) => s.id === slide?.id)
  const status = !slides.length ? '' : dirty ? 'Gemmer …' : path ? `Gemt i ${fileName(path)}` : 'Ikke gemt som fil endnu'
  const none = !slides.length
  const viewing = collab.viewing
  const info = canvasState?.info
  const command = (name: string) => {
    canvas.current?.send('command', { name })
    canvas.current?.focus()
  }
  const newSlide: Item[] = [
    { label: 'Layouts', body: (close) => <LayoutCards role="menuitem" onPick={(l) => { close(); addSlide(l) }} /> },
    'line',
    { icon: 'html', label: 'Fra en HTML-fil', run: importFile },
    { icon: 'code', label: 'Fra kode', run: () => setModal({ kind: 'paste' }) },
  ]
  const fileMenu: Item[] = [
    { icon: 'home', label: 'Startside', disabled: collab.active, run: () => setView('start') },
    { icon: 'open', label: 'Åbn', keys: 'mod+o', disabled: collab.active, run: openFile },
    { icon: 'save', label: 'Gem', keys: 'mod+s', disabled: none, run: saveNow },
    { icon: 'saveAs', label: 'Gem som', keys: 'mod+shift+s', disabled: none, run: saveAs },
    'line',
    { icon: 'html', label: 'Importér HTML', disabled: viewing, run: importFile },
    { icon: 'code', label: 'Indsæt kode', disabled: viewing, run: () => setModal({ kind: 'paste' }) },
    'line',
    { icon: spelling ? 'check' : 'spell', label: spelling ? 'Stavekontrol er slået til' : 'Slå stavekontrol til', run: () => setSpelling(!spelling) },
    'line',
    { icon: 'download', label: 'Eksportér', disabled: none, run: () => setModal({ kind: 'export' }) },
    { icon: 'template', label: 'Gem som skabelon', disabled: none, run: () => { setTemplateName(deck.title); setModal({ kind: 'template' }) } },
    { icon: 'history', label: 'Tidligere udgaver', disabled: none || viewing, run: () => setModal({ kind: 'history' }) },
  ]
  const first = Math.max(0, slides.findIndex((s) => !s.hidden))
  /** Altid fra starten, så tiden passer. */
  const rehearse = (single: boolean) => void present(single, first, true)
  const presentMenu: Item[] = [
    { icon: 'play', label: 'Fra det her slide', keys: 'mod+enter', run: () => void present() },
    { icon: 'reset', label: 'Fra starten', run: () => void present(false, first) },
    { icon: 'monitor', label: 'Kun på den her skærm', run: () => void present(true) },
    'line',
    { icon: 'timer', label: 'Øv dit oplæg', run: () => rehearse(true) },
    { icon: 'screens', label: 'Øv med den store skærm', run: () => rehearse(false) },
    { icon: 'history', label: 'Se dine øvelser', run: () => setModal({ kind: 'rehearsal' }) },
    'line',
    { icon: 'phone', label: 'Mobilen som fjernbetjening', run: () => setModal({ kind: 'phone' }) },
    { icon: 'screens', label: 'Afprøv skærmene', run: () => setModal({ kind: 'displays' }) },
  ]
  const act = (icon: IconName, label: string, name: string, keys?: string, disabled = false) => ({ icon, label, keys, disabled, run: () => command(name) })
  /** Det, der giver mening for det valgte. Uden noget valgt handler menuen om slidet. */
  const canvasMenu = (): Item[] => {
    const pasteItem: Item = { icon: 'paste', label: 'Indsæt', keys: 'mod+v', run: pasteNow }
    const marginOn = !!margin
    if (!info) return [
      pasteItem,
      act('selectAll', 'Vælg alt', 'all', 'mod+a', !canvasState?.layers.length),
      ...(canvasState?.locks ? [act('unlock', 'Lås alt op', 'unlockAll')] : []),
      'line',
      { icon: 'type', label: 'Tekst', run: () => insert('body') },
      { icon: 'image', label: 'Billede eller video', run: () => insertMedia() },
      { icon: 'plus', label: 'Flere elementer', run: () => openSide('insert') },
      'line',
      { icon: 'margin', label: marginOn ? 'Slå margenen fra' : 'Slå margenen til', run: () => change((d) => ({ ...d, margin: { ...MARGIN, ...d.margin, on: !marginOn } })) },
      { icon: 'duplicate', label: many ? 'Dublér de valgte slides' : 'Dublér slidet', run: duplicate },
    ]
    if (info.locked) return [
      act('unlock', 'Lås op', 'lock', 'mod+l'),
      'line',
      act('copy', 'Kopiér', 'copy', 'mod+c'),
      pasteItem,
      { icon: 'comment', label: 'Kommentér', run: () => openSide('comments') },
    ]
    return [
      act('cut', 'Klip', 'cut', 'mod+x'),
      act('copy', 'Kopiér', 'copy', 'mod+c'),
      pasteItem,
      act('duplicate', 'Dublér', 'duplicate', 'mod+d'),
      'line',
      act('look', 'Kopiér udseende', 'copyLook'),
      ...(look ? [{ icon: 'wand' as const, label: 'Indsæt udseende', run: () => { canvas.current?.send('style', { styles: look, key: '' }); canvas.current?.focus() } }] : []),
      'line',
      ...(info.groupable || !info.grouped ? [act('group', 'Gruppér', 'group', 'mod+g', !info.groupable)] : []),
      ...(info.grouped ? [act('ungroup', 'Opløs gruppen', 'ungroup', 'mod+shift+g')] : []),
      ...(info.fixed ? [act('unlock', 'Lås op', 'lock', 'mod+l')] : [act('lock', 'Lås position', 'lock', 'mod+l')]),
      act('lockFull', 'Lås helt', 'lockAll', 'mod+shift+l'),
      'line',
      { label: 'Lag', tools: [act('front', 'Forrest', 'front', 'mod+shift+]'), act('up', 'Et lag frem', 'forward', 'mod+]'), act('arrowDown', 'Et lag tilbage', 'backward', 'mod+['), act('back', 'Bagerst', 'back', 'mod+shift+[')] },
      ...(info.fixed ? [] : [
        { label: 'Vandret', tools: [act('alignLeft', 'Venstre', 'alignLeft'), act('alignCenter', 'Midt, vandret', 'alignCenter'), act('alignRight', 'Højre', 'alignRight'), ...(info.units > 2 ? [act('spreadX', 'Fordel vandret', 'distributeX')] : [])] },
        { label: 'Lodret', tools: [act('alignTop', 'Top', 'alignTop'), act('alignMiddle', 'Midt, lodret', 'alignMiddle'), act('alignBottom', 'Bund', 'alignBottom'), ...(info.units > 2 ? [act('spreadY', 'Fordel lodret', 'distributeY')] : [])] },
      ]),
      ...(info.kind === 'table' ? [{ label: 'Tilføj', tools: [act('rowAdd', 'Række under', 'rowAdd'), act('columnAdd', 'Kolonne til højre', 'columnAdd')] }] : []),
      'line',
      ...(info.kind === 'code' ? [act('edit', 'Redigér kode', 'text')] : []),
      ...(info.kind === 'image' ? [{ icon: 'replace' as const, label: 'Skift billede', run: replaceImage }] : []),
      { icon: 'comment', label: 'Kommentér', run: () => openSide('comments') },
      act('trash', 'Slet', 'delete'),
    ]
  }
  /** Svarer slidet, hvilke af ordene der er stavet forkert. */
  const spell = async (words: string[]) => {
    try { canvas.current?.send('spelled', { words, wrong: await checkWords(words) }) } catch { /* så er der bare ingen streger */ }
  }
  const slideMenu = (): Item[] => [
    { icon: 'slide', label: 'Nyt slide efter', run: () => addSlide(SLIDE_LAYOUTS[0]) },
    'line',
    { icon: 'cut', label: 'Klip', keys: 'mod+x', run: () => { void copySlides().then(remove) } },
    { icon: 'copy', label: many ? `Kopiér ${chosen.length} slides` : 'Kopiér', keys: 'mod+c', run: copySlides },
    { icon: 'paste', label: slidesCopied > 1 ? `Indsæt ${slidesCopied} slides` : 'Indsæt', keys: 'mod+v', disabled: !slidesCopied, run: pasteSlides },
    { icon: 'duplicate', label: 'Dublér', keys: 'mod+d', run: duplicate },
    'line',
    { icon: slide?.hidden ? 'eye' : 'eyeOff', label: slide?.hidden ? 'Vis igen' : 'Spring over', run: hide },
    'line',
    { icon: 'up', label: 'Flyt op', keys: 'alt+↑', disabled: chosen[0] === slides[0]?.id, run: moveUp },
    { icon: 'arrowDown', label: 'Flyt ned', keys: 'alt+↓', disabled: chosen.at(-1) === slides.at(-1)?.id, run: moveDown },
    'line',
    { icon: 'play', label: 'Præsentér herfra', run: () => void present() },
    { icon: 'trash', label: many ? `Slet ${chosen.length} slides` : 'Slet', run: remove },
  ]
  const sideContent = () => {
    if (!slide) return null
    if (side === 'slide') return <div className="pad"><LayoutCards onPick={addSlide} /></div>
    if (side === 'text') return <TextPanel onInsert={insert} />
    if (side === 'insert') return <InsertPanel onOpen={openSide} onFile={() => insertMedia()} onAudio={() => insertMedia(true)} onFooter={() => { setMode('edit'); canvas.current?.send('select', { path: '' }); toggleFooter(true); setTimeout(() => document.getElementById('footer-settings')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250) }} onPrototype={() => setModal({ kind: 'prototype', current: null })} onComment={() => openSide('comments')} />
    if (side === 'shapes' || side === 'icons' || side === 'layouts' || side === 'table') return <Elements key={side} tab={side} colors={elementColors()} onInsert={(html, many) => insertHtml(html, {}, many ? 'insertMany' : 'insert')} />
    if (side === 'media') return <MediaPanel slides={slides} source={slide.source} onInsert={addMedia} />
    if (side === 'data') return <DataPanel data={data} deck={deck} onInsert={insertChart} onSlides={chartSlides} onImport={importData} onUpdate={updateData} onSpread={spreadData} />
    if (side === 'code') return <CodePanel snippets={snippets} host={codeHost} vars={codeVars} canApply={mode === 'edit' && info?.count === 1 && info.kind !== 'code' && !info.locked} onInsert={newCode} onApply={(code) => { setElementCode(code); canvas.current?.focus() }} />
    if (side === 'style') return <StylePanel deck={deck} paper={canvasState?.paper} onChange={store.changeOutside} />
    if (side === 'layers') return <LayersPanel layers={canvasState?.layers ?? []} onSelect={(path, add) => canvas.current?.send('select', { path, add })} onMenu={(x, y) => setMenu({ x, y, on: 'canvas' })} />
    if (side === 'ai') return <AiPanel ai={ai} />
    if (side === 'comments') return (
      <Comments deck={deck} slide={slide} onElement={!!info} name={collab.name} setName={collab.setName} chosen={thread} readOnly={viewing}
        onChoose={(id) => { if (id !== thread) canvas.current?.send('findThread', { id }); setThread(id) }}
        onAdd={addComment} onChange={(c) => editComments(slide.id, c)} onSlide={(id) => { setSelected(id); setFollowing(false) }} />
    )
    return (
      <ol className="slides" onPointerDown={() => { area.current = 'list' }} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropAt(null)}>
        {slides.map((s, i) => {
          const still = ready.slides.find((r) => r.id === s.id)
          return (
            <li
              key={s.id}
              draggable={!viewing}
              className={dropAt === i ? 'drop-before' : dropAt === i + 1 && i === slides.length - 1 ? 'drop-after' : ''}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', s.id)
                e.dataTransfer.effectAllowed = 'move'
                if (!chosen.includes(s.id)) pickSlide(s.id)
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
                if (dragged && dropAt !== null) move(chosen.includes(dragged) ? chosen : [dragged], dropAt)
                setDragged(null)
                setDropAt(null)
              }}
            >
              <button className="thumb" data-hidden={!!s.hidden} aria-current={s.id === slide.id} data-marked={many && chosen.includes(s.id)} aria-label={`Slide ${i + 1}`} onClick={(e) => clickSlide(s.id, e)}
                onContextMenu={(e) => { if (viewing) return; if (!chosen.includes(s.id)) pickSlide(s.id); setMenu({ x: e.clientX, y: e.clientY, on: 'slide' }) }}>
                <span className="number">{i + 1}</span>
                <span className="here">
                  {openThreads(s).length > 0 && <u title="Åbne kommentarer">{openThreads(s).length}</u>}
                  {s.transition && <span title="Har en overgang"><Icon name="transition" size={14} /></span>}
                  {ai.slides.includes(s.id) && <span className="by-ai" title="Ændret af AI"><Icon name="ai" size={14} /></span>}
                  {collab.people.filter((p) => p.slide === s.id).map((p) => <i key={p.id} style={{ background: p.color }} title={p.name} />)}
                </span>
                <span className="mini">
                  {still && <LazyFrame url={slideUrl(ready, still, true)} title={`Slide ${i + 1}`} />}
                  {s.hidden && <em title="Springes over"><Icon name="eyeOff" size={15} /></em>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <main className="editor">
      {message && (
        <p className="message" role="status">
          <Icon name="info" />
          <span>{message}</span>
          <Tool icon="close" label="Skjul beskeden" onClick={() => setMessage('')} />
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
      ) : (
      <div className="shell">
        <Rail side={none ? null : side} viewing={viewing || none} comments={commentCount} ai={ai.on} homeDisabled={collab.active} onSide={openSide} onHome={() => setView('start')} />
        <header className="bar">
          <Menu label="Fil" className="quiet" items={fileMenu}>Fil<Icon name="down" size={15} /></Menu>
          <input className="title" aria-label="Titel" readOnly={viewing} value={deck.title} onChange={(e) => change((d) => ({ ...d, title: e.target.value }), 'title')} />
          <span className="muted status">{status}</span>
          <span className="spacer" />
          {!viewing && (
            <>
              <Tool icon="undo" label="Fortryd" keys="mod+z" onClick={undo} disabled={!canUndo} />
              <Tool icon="redo" label="Gentag" keys="mod+shift+z" onClick={redo} disabled={!canRedo} />
              <Tool icon="search" label="Søg og erstat" keys="mod+f" disabled={none} onClick={() => setModal({ kind: 'find' })} />
              <span className="gap" />
            </>
          )}
          {updates.update && <button className="new" onClick={() => setModal({ kind: 'update' })}><Icon name="download" />Ny version</button>}
          <Avatars people={collab.people} />
          <button className="quiet" aria-pressed={collab.active} onClick={() => setModal({ kind: 'collab' })}><Icon name="users" />Kollab</button>
          <span className="stage-button">
            <button className="light" onClick={() => present()} disabled={none || starting} title={`Præsentér (${shortcut('mod+enter')})`}><Icon name="present" />{starting ? 'Starter …' : 'Præsentér'}</button>
            <Menu label="Flere måder at præsentere på" className="light" align="right" items={presentMenu} disabled={none || starting}><Icon name="down" size={16} /></Menu>
          </span>
        </header>

        {!slide ? (
          <section className="empty">
            <h1>Start med dit første slide</h1>
            <p>Har du HTML, bliver hver &lt;section&gt; til et slide, og talenoter kan ligge i &lt;aside class="notes"&gt;.</p>
            <div className="big-actions">
              <button onClick={() => addSlide(SLIDE_LAYOUTS[0])}><Icon name="slide" size={24} /><span><strong>Tomt slide</strong>Byg det op fra bunden</span></button>
              <button onClick={importFile}><Icon name="html" size={24} /><span><strong>HTML-fil</strong>Vælg en fil fra computeren</span></button>
              <button onClick={() => setModal({ kind: 'paste' })}><Icon name="code" size={24} /><span><strong>Kode</strong>Sæt HTML ind, fx fra en AI</span></button>
              <button onClick={() => importText(example)}><Icon name="eye" size={24} /><span><strong>Eksempel</strong>Se, hvad Offstage kan</span></button>
            </div>
          </section>
        ) : (
          <div className="work" data-side={side ?? undefined} data-panel={mode === 'edit' || undefined}>
            {side && (
              <aside className="side-panel" aria-label={SIDES[side].name}>
                <header data-back={isInsert(side) || undefined}>
                  {isInsert(side) && <Tool icon="left" label="Tilbage til Indsæt" onClick={() => setSide('insert')} />}
                  <h2>{SIDES[side].name}</h2>
                  {side === 'slides' && !viewing && <Menu label="Nyt slide" className="quiet" items={newSlide}><Icon name="plus" />Nyt</Menu>}
                  <Tool icon="collapse" label="Fold ind" onClick={() => setSide(null)} />
                </header>
                <Safe name={SIDES[side].name}>{sideContent()}</Safe>
              </aside>
            )}

            <section className="center" onPointerDown={() => { area.current = 'canvas' }}>
              {viewing ? (
                <div className="strip viewing">
                  <Icon name="eye" /><span>Du ser med og kan ikke ændre noget.</span>
                  <span className="spacer" />
                  {following ? <span className="muted">Følger værten</span> : <button onClick={() => setFollowing(true)}><Icon name="users" />Følg værten</button>}
                </div>
              ) : (
                <div className="strip">
                  <div className="segment">
                    <button aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}><Icon name="edit" size={16} />Redigér</button>
                    <button aria-pressed={mode === 'play'} onClick={() => setMode('play')}><Icon name="play" size={16} />Afspil</button>
                    <button aria-pressed={mode === 'html'} onClick={() => setMode('html')}><Icon name="code" size={16} />HTML</button>
                  </div>
                  <span className="spacer" />
                  {mode === 'edit' && info ? (
                    <div className="tools" role="group" aria-label="Det valgte">
                      <Tool icon="duplicate" label="Dublér" keys="mod+d" disabled={info.locked} onClick={() => command('duplicate')} />
                      {info.grouped
                        ? <Tool icon="ungroup" label="Opløs gruppen" keys="mod+shift+g" onClick={() => command('ungroup')} />
                        : <Tool icon="group" label="Gruppér" keys="mod+g" disabled={!info.groupable} onClick={() => command('group')} />}
                      <Tool icon={info.fixed ? 'unlock' : 'lock'} label={info.fixed ? 'Lås op' : 'Lås position'} keys="mod+l" pressed={info.fixed} onClick={() => command('lock')} />
                      <Tool icon="comment" label="Kommentér" onClick={() => setSide('comments')} />
                      <Tool icon="trash" label="Slet" disabled={info.locked} onClick={() => command('delete')} />
                    </div>
                  ) : (
                    <div className="tools" role="group" aria-label="Slidet">
                      <Menu label="Nyt slide" className="tool" align="right" items={newSlide}><Icon name="plus" /></Menu>
                      <Tool icon="duplicate" label={many ? `Dublér ${chosen.length} slides` : 'Dublér slidet'} onClick={duplicate} />
                      <Tool icon="margin" label={margin ? 'Slå margenen fra' : 'Hold alt inden for en margen'} pressed={!!margin} onClick={() => change((d) => ({ ...d, margin: { ...MARGIN, ...d.margin, on: !margin } }))} />
                      <Tool icon={slide.hidden ? 'eyeOff' : 'eye'} label={slide.hidden ? 'Vis slidet igen' : 'Spring slidet over'} pressed={!!slide.hidden} onClick={hide} />
                      <Tool icon="trash" label={many ? `Slet ${chosen.length} slides` : 'Slet slidet'} onClick={remove} />
                    </div>
                  )}
                </div>
              )}
              {mode === 'html' ? (
                <CodeEditor key={slide.id} value={slide.html} shared={collab.active} onChange={(html) => edit({ html }, 'html')} />
              ) : (
                <div className="stage">
                  {shown && viewing && <SlideFrame key={shown.id} url={slideUrl(ready, shown)} title="Valgt slide" />}
                  {shown && mode === 'play' && !viewing && <PlayFrame key={shown.id} deck={ready} slide={shown} onGo={setSelected} />}
                  {shown && mode === 'edit' && (
                    <Canvas
                      key={`${editUrl(ready, shown)} ${collab.active}`}
                      ref={canvas}
                      url={editUrl(ready, shown)}
                      html={slide.html}
                      source={slide.source}
                      revision={revision}
                      clip={clip}
                      zoom={zoom}
                      onZoom={setZoom}
                      onScale={setShownScale}
                      onPickImage={replaceImage}
                      onLoad={(first) => store.canvasLoad(slide.id, first)}
                      onLoaded={store.canvasLoaded}
                      onReady={() => { canvas.current?.send('spelling', { on: spelling }); collab.showPeers(); showThreads(); showMargin(); showFoot(); showCodes(true) }}
                      onCodeNew={(id, code) => store.setCode(slide.id, id, code, `canvas-copy${slide.id}`, false)}
                      onOpenCode={(id) => setModal({ kind: 'code', id })}
                      onCodeErrors={setCodeErrors}
                      onThread={(id) => { setThread(id); setSide('comments') }}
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
                      onCopied={copied}
                      onLook={setLook}
                      onMenu={(x, y, word, only) => { area.current = 'canvas'; setMenu({ x, y, on: 'canvas', word, only }) }}
                      onSpell={(words) => void spell(words)}
                      onTable={(rows) => insertHtml(tableHtml(rows, true, elementColors()))}
                      onFailed={setMessage}
                    />
                  )}
                  {playCode && (
                    <div className="playing">
                      <SlideFrame key={playCode.url} url={playCode.url} title="Koden bliver afspillet" sound="none" />
                      <div className="play"><span>Afspiller koden</span><button onClick={() => playElement(playCode.id)}><Icon name="reset" />Stop og nulstil</button></div>
                    </div>
                  )}
                </div>
              )}
              <div className="notes">
                <label htmlFor="notes"><Icon name="notes" size={16} />Noter</label>
                <span className="spacer" />
                {mode === 'edit' && (
                  <div className="zooming">
                    <Tool icon="minus" label="Zoom ud" keys="mod+-" onClick={() => canvas.current?.zoomBy(0.8)} />
                    <Menu label="Zoom" align="right" items={[
                      { icon: 'reset', label: 'Tilpas til vinduet', keys: 'mod+0', run: () => setZoom(0) },
                      'line',
                      ...[50, 100, 200, 300].map((p): Item => ({ icon: 'search', label: `${p} %`, keys: p === 100 ? 'mod+1' : undefined, run: () => canvas.current?.zoomTo(p / 100) })),
                    ]}>{Math.round(shownScale * 100)} %</Menu>
                    <Tool icon="plus" label="Zoom ind" keys="mod++" onClick={() => canvas.current?.zoomBy(1.25)} />
                  </div>
                )}
                <div className="pager">
                  <Tool icon="left" label="Forrige slide" disabled={!index} onClick={() => pickSlide(slides[index - 1].id)} />
                  <span>{index + 1} / {slides.length}</span>
                  <Tool icon="right" label="Næste slide" disabled={index === slides.length - 1} onClick={() => pickSlide(slides[index + 1].id)} />
                </div>
                <SharedTextarea key={slide.id} id="notes" spellCheck={spelling} readOnly={viewing} value={slide.notes} placeholder="Kun du ser dem, når du præsenterer" onChange={(notes) => edit({ notes }, 'notes')} />
              </div>
            </section>

            {mode === 'edit' && (
              <div className="panel-area" onPointerDown={() => { area.current = 'canvas' }}>
                {canvasState && (
                  <Safe name="panelet"><Panel link={info && <LinkField value={info.link} words={info.linkText} deck={deck} slide={slide.id} onChange={(to) => canvas.current?.send('link', { to })} />} elementCode={(
                    <ElementCode code={slide.codes?.[info?.code ?? ''] ?? null} error={playError?.id === info?.code ? playError : null} playing={!!playCode} run={codeOn}
                      onChange={setElementCode} onPlay={() => info?.code && playElement(info.code)} onRemove={() => setElementCode(null)} onAllow={allowCode}
                      onKeep={(name) => { const code = slide.codes?.[info?.code ?? '']; if (code) void snippets.keep([{ name, kind: 'effect', code: { ...code, html: '' }, width: 480, height: 200 }]) }} />
                  )} codeError={codeErrors[info?.code ?? '']} codeOn={codeOn} onAllowCode={allowCode} state={canvasState} canvas={() => canvas.current} onReplaceImage={replaceImage} onPrototype={onPrototype} chart={chartSection}
                    slide={<SlideSettings deck={deck} slide={slide} index={index} state={canvasState} onSlide={(part) => edit(part, '')} onDeck={change} onCanvas={(type, data) => canvas.current?.send(type, data)} />} /></Safe>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {menu && slide && <ContextMenu x={menu.x} y={menu.y} items={menu.on === 'slide' ? slideMenu() : menu.only ? spellItems : spellItems.length ? [...spellItems, 'line', ...canvasMenu()] : canvasMenu()} onClose={() => setMenu(null)} />}

      {modal?.kind === 'rehearsal' && (
        <RehearsalDialog deck={deck} onClose={close} onAgain={() => { close(); rehearse(true) }} onSlide={(id) => { close(); pickSlide(id) }}
          onMinutes={(minutes) => change((d) => ({ ...d, minutes }), 'minutes')} />
      )}
      {modal?.kind === 'template' && (
        <Dialog title="Gem som skabelon" onClose={close}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); if (templateName.trim()) { close(); void saveTemplate() } }}>
            <label className="stack">
              <span>Navn</span>
              <input className="name" value={templateName} maxLength={60} onChange={(e) => setTemplateName(e.target.value)} />
            </label>
            <p className="muted">Alle slides, billeder, skrifttyper og noter kommer med. Findes navnet allerede, bliver den gamle skabelon erstattet.</p>
            <div className="row"><button className="primary" disabled={!templateName.trim()}><Icon name="save" />Gem skabelon</button></div>
          </form>
        </Dialog>
      )}
      {modal?.kind === 'paste' && (
        <Dialog title="Indsæt HTML" onClose={close}>
          <textarea className="code" aria-label="HTML-kode" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!pasted.trim()} onClick={() => { importText(pasted); setPasted('') }}><Icon name="slides" />Lav slides</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'import' && (
        <Importer input={modal.input} onDone={imported} onClose={closeImport} onFailed={(m) => { closeImport(); setMessage(m) }} />
      )}
      {modal?.kind === 'update' && updates.update && (
        <UpdateDialog update={updates.update} current={updates.version} ready={updates.ready} onClose={close} prepare={async () => {
          if (collab.active) throw 'Stop samarbejdet, før du opdaterer.'
          if (slides.length && !fresh || dirty) await save(path)
          return { path, slide: slide?.id ?? '', editing: view === 'editor' && slides.length > 0 }
        }} />
      )}
      {modal?.kind === 'code' && slide?.codes?.[modal.id] && ready && (
        <CodeDialog
          code={slide.codes[modal.id]}
          host={codeHost}
          vars={codeVars}
          run={codeOn}
          size={{ w: Math.max(40, info?.code === modal.id ? info.w : 800), h: Math.max(40, info?.code === modal.id ? info.h : 450) }}
          onChange={(code) => store.setCode(slide.id, modal.id, code, `code${modal.id}`)}
          onAllow={allowCode}
          onKeep={(name) => {
            const scale = Number(slide.html.match(new RegExp(`data-code="${modal.id}"[^>]*data-code-scale="([\\d.]+)"|data-code-scale="([\\d.]+)"[^>]*data-code="${modal.id}"`))?.slice(1).find(Boolean)) || 1
            const full = 1920 / (slide.width ?? 1920) / scale
            void snippets.keep([{ name, kind: 'element', code: slide.codes![modal.id], width: Math.round((info?.w ?? 800) * full), height: Math.round((info?.h ?? 450) * full) }])
          }}
          onClose={close}
        />
      )}
      {snippets.incoming && (
        <Dialog title={snippets.incoming.length === 1 ? 'Importér snippet' : `Importér ${snippets.incoming.length} snippets`} onClose={snippets.refuse}>
          <ul className="incoming">{snippets.incoming.map((s, i) => <li key={i}><Icon name={s.kind === 'effect' ? 'wand' : 'code'} />{s.name}<span className="muted">{s.kind === 'effect' ? 'Effekt' : 'Element'}</span></li>)}</ul>
          <p>Der er kode i dem. Importér dem kun, hvis du stoler på den, du har fået filen fra.</p>
          <div className="row"><button className="primary" onClick={snippets.accept}><Icon name="check" />Importér</button><button onClick={snippets.refuse}>Annullér</button></div>
        </Dialog>
      )}
      {modal?.kind === 'code-ask' && (
        <Dialog title="Skal koden i præsentationen køre?" onClose={close}>
          <p>Der er {unknown.length === 1 ? 'et element' : `${unknown.length} elementer`} med JavaScript, som ikke er skrevet på den her computer. Sig kun ja, hvis du stoler på den, du har fået præsentationen fra.</p>
          <p className="muted">Koden kører isoleret og kan ikke læse dine filer. Siger du nej, bliver elementerne vist uden JavaScript.</p>
          <div className="row">
            <button className="primary" onClick={() => { allowCode(); close() }}><Icon name="check" />Kør koden</button>
            <button onClick={close}>Vis uden</button>
          </div>
        </Dialog>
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
      {modal?.kind === 'phone' && <Dialog title="Mobilen som fjernbetjening" onClose={close}><PhoneRemote /></Dialog>}
      {modal?.kind === 'displays' && <Dialog title="Skærme" onClose={close}><Displays /></Dialog>}
      {modal?.kind === 'recovery' && (
        <Dialog title="Du har en præsentation, der ikke blev gemt" onClose={close}>
          <p>Vil du fortsætte, hvor du slap?</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void attempt(async () => load(await invoke<Opened>('open_recovery'))) }}><Icon name="check" />Fortsæt</button>
            <button onClick={() => { close(); void attempt(() => invoke('new_deck')) }}>Slet den</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'mirror' && (
        <Dialog title="Skærmene er stadig udvidet" onClose={close}>
          <p>Offstage lukkede uventet midt i en præsentation. Før det var skærmene dubleret.</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void attempt(() => invoke('display_action', { action: 'mirror' })) }}><Icon name="duplicate" />Dublér igen</button>
            <button onClick={() => { close(); void attempt(() => invoke('display_action', { action: 'forget' })) }}>Behold udvidet</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'failed' && (
        <Dialog title="Kunne ikke starte på den eksterne skærm" onClose={close}>
          <p>{modal.message}</p>
          <p>Du kan vise slides uden noter på denne skærm. Tryk N undervejs for at slå noterne til.</p>
          <div className="row">
            <button className="primary" onClick={() => present()}><Icon name="refresh" />Prøv igen</button>
            <button onClick={() => present(true)}>Vis på én skærm</button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'unsaved' && (
        <Dialog title="Gem præsentationen først?" onClose={close}>
          <p>Den er ikke gemt som fil og forsvinder, når du går videre.</p>
          <div className="row">
            <button className="primary" onClick={() => { close(); void saveAs() }}><Icon name="save" />Gem som fil</button>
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
