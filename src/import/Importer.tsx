import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import type { Deck, Slide } from '../deck'
import { Icon, type IconName } from '../ui/Icon'
import { Dialog } from '../Dialog'
import {
  type Block, type Decision, groupsOf, type Measure, PageFrame, type Part, suggest, widthFor, widthForPage,
} from './frame'
import { slidePrompt } from './prompt'

export type Input = { path: string } | { html: string }
type Read = { deck: Deck; warnings: string[]; scripts: boolean; code: boolean; text: string }
type Choice = 'split' | 'fit' | 'scroll' | 'ai'
type Page = { read: Read; blocks: Block[]; sizes: Map<number, Measure>; warnings: string[] }

type Props = {
  input: Input
  onDone: (deck: Deck, warnings: string[]) => void
  onClose: () => void
  onFailed: (message: string) => void
}

const SHOWN = 1440
const textLength = (html: string) => {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  body.querySelectorAll('script, style, noscript, template').forEach((el) => el.remove())
  return (body.textContent ?? '').replace(/\s+/g, ' ').length
}
const list = (names: (string | number)[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} og ${names.at(-1)}` : String(names[0]))

/** Undersøger HTML før import. Et færdigt oplæg går lige igennem. Ellers vælger man, hvad der skal ske med siden. */
export function Importer({ input, onDone, onClose, onFailed }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const element = useRef<HTMLIFrameElement>(null)
  const [frame, setFrame] = useState<PageFrame | null>(null)
  const [page, setPage] = useState<Page | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice>('split')
  const [cuts, setCuts] = useState(new Set<number>())
  const [skipped, setSkipped] = useState(new Set<number>())
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exploring, setExploring] = useState(false)
  const on = useRef({ onDone, onFailed })
  on.current = { onDone, onFailed }

  useEffect(() => {
    let stopped = false
    const frame = new PageFrame(element.current!)

    async function run() {
      let read = await invoke<Read>('import_open', input)
      if (stopped) return
      if (read.code) return setCode(read.text)

      const notes: string[] = []
      if (read.scripts) {
        // Et oplæg med sin egen kode får lov at beholde den, så animationer og knapper virker.
        await frame.inspect(read.deck)
        const plain = await frame.ask<Decision>('decide', { notes: !!read.deck.slides[0].notes }, 1920)
        if (stopped) return
        if (plain.deck && plain.selector && plain.count > 1) {
          const found = await keepAlive(read, plain).catch((e) => { console.error(e); return null })
          if (stopped) return
          if (found) return finishDeck(read, plain, [...read.warnings], found)
        }
      }
      if (read.scripts) {
        const captured = await frame.capture(read.deck).catch(() => null)
        if (stopped) return
        if (captured) {
          const [source] = Object.values(read.deck.sources)
          // Kommer teksten først frem, når scripts kører, gemmes resultatet i stedet for koden bag.
          const built = captured.text > textLength(read.deck.slides[0].html) * 1.3 + 40
          const styles = captured.styles.map(String).filter((css) => built || !source.head.includes(css))
          if (built || styles.length) read = await invoke<Read>('import_rendered', { html: built ? captured.html : null, styles })
          if (built) notes.push('Siden er bygget med JavaScript. Offstage har gemt, hvordan den så ud, så knapper og menuer på den virker ikke.')
        }
      }

      await frame.inspect(read.deck)
      const decision = await frame.ask<Decision>('decide', { notes: !!read.deck.slides[0].notes }, 1920)
      if (stopped) return
      const warnings = [...read.warnings, ...notes]
      if (decision.deck) return finishDeck(read, decision, warnings)

      const { blocks } = await frame.ask<{ blocks: Block[] }>('describe', {}, SHOWN)
      const sizes = await frame.measureAll()
      if (stopped) return
      frame.resize(SHOWN)
      const start = suggest(blocks, sizes)
      setCuts(start.cuts)
      setSkipped(start.skipped)
      const parts = groupsOf(blocks.length, start.cuts, start.skipped).filter((g) => !g.skip).length
      setChoice(parts > 1 ? 'split' : widthForPage(sizes) <= 2560 ? 'fit' : 'scroll')
      setPage({ read, blocks, sizes, warnings })
      setFrame(frame)
    }

    async function keepAlive(read: Read, d: Decision): Promise<Deck | null> {
      setExploring(true)
      // CSS, som koden selv har lavet, fx Tailwind, skal også være der, når koden ikke kører.
      const captured = await frame.capture(read.deck).catch(() => null)
      const deck = await invoke<Deck>('import_own', { css: d.selector, key: '', seen: [] })
      const { key, slides } = await frame.explore(deck)
      const [source] = Object.values(read.deck.sources)
      const styles = (captured?.styles ?? []).map(String).filter((css) => !source.head.includes(css))
      if (styles.length) await invoke('import_rendered', { html: null, styles })
      return invoke<Deck>('import_own', { css: d.selector, key, seen: slides })
    }

    async function finishDeck(read: Read, d: Decision, warnings: string[], alive?: Deck) {
      let deck = alive ?? (d.selector ? await invoke<Deck>('import_split', { css: d.selector }) : read.deck)
      if (d.size && d.size.width < 1900) {
        // Siden blev skiftet ud, mens oplægget blev bladret igennem.
        if (alive) await frame.inspect((await invoke<Read>('import_rendered', { html: null, styles: [] })).deck)
        // Har slides en fast størrelse, fx 1280 × 720, skal lærredet passe til den.
        const again = await frame.ask<{ width?: number; height?: number }>('size', { selector: d.selector }, 1600)
        const ratio = d.size.width / d.size.height
        if (again.width === d.size.width && again.height === d.size.height && ratio > 1.2) {
          const width = Math.max(d.size.width, Math.round((d.size.height * 16) / 9))
          const id = Object.keys(deck.sources)[0]
          const center = `<style>html,body{padding:0!important;margin:0!important}${d.selector}{margin:0 auto!important}</style>`
          deck = {
            ...deck,
            sources: { [id]: { ...deck.sources[id], head: deck.sources[id].head + center } },
            slides: deck.slides.map((s) => ({ ...s, width })),
          }
        }
      }
      if (stopped) return
      if (d.left.length) warnings.push(`Uden for slides og derfor ikke med: ${list(d.left)}.`)
      if (d.tall.length) warnings.push(`Der er mere indhold end plads på slide ${list(d.tall)}.`)
      on.current.onDone(deck, warnings)
    }

    run().catch((e) => { if (!stopped) on.current.onFailed(String(e)) })
    return () => { stopped = true }
  }, [input])

  // Siden vises i samme bredde, som når den deles. Kun hele siden på ét slide vises smallere eller bredere.
  const groups = page ? groupsOf(page.blocks.length, cuts, skipped) : []
  const kept = groups.filter((g) => !g.skip)
  const whole = page ? widthForPage(page.sizes) : SHOWN
  const width = choice === 'fit' ? whole : SHOWN
  useEffect(() => {
    if (!frame || !page) return
    const place = () => {
      const scale = box.current!.clientWidth / width
      frame.resize(width)
      // Delingen bruger en højere ramme, så man kan se flere slides ad gangen.
      if (choice === 'split' || choice === 'ai') element.current!.style.height = `${box.current!.clientHeight / scale}px`
      element.current!.style.transform = `scale(${scale})`
      if (choice === 'split') frame.tell('draw', { groups, scale })
      else frame.tell('clear')
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [frame, page, choice, cuts, skipped, width])

  useEffect(() => {
    const flip = (set: Set<number>, i: number) => {
      const next = new Set(set)
      if (!next.delete(i)) next.add(i)
      return next
    }
    const receive = (e: MessageEvent) => {
      const m = e.data
      if (e.source !== element.current?.contentWindow || m?.offstage !== 'inspect') return
      if (m.type === 'cut' && Number.isInteger(m.at)) setCuts((c) => flip(c, m.at))
      else if (m.type === 'skip' && Number.isInteger(m.from) && Number.isInteger(m.to)) {
        setSkipped((s) => {
          const next = new Set(s)
          const all = Array.from({ length: Math.min(500, m.to - m.from + 1) }, (_, i) => m.from + i)
          const add = !next.has(m.from)
          for (const i of all) add ? next.add(i) : next.delete(i)
          return next
        })
        setCuts((c) => new Set([...c, m.from, m.to + 1]))
      }
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [])

  async function finish() {
    if (!page || !frame) return
    setBusy(true)
    try {
      const { deck } = page.read
      const [original] = deck.slides
      if (choice !== 'split') return onDone({ ...deck, slides: [{ ...original, width, ...(choice === 'scroll' && { scroll: true }) }] }, page.warnings)
      const { slides } = await frame.ask<{ slides: Part[] }>('build', { groups: kept }, SHOWN)
      const made = await Promise.all(slides.map(async (part, i): Promise<Slide> => ({
        id: await invoke<string>('create_id'),
        source: original.source,
        notes: i ? '' : original.notes,
        before: String(part.before),
        after: String(part.after),
        html: String(part.html),
        width: widthFor(page.sizes, kept[i].from, kept[i].to),
      })))
      onDone({ ...deck, slides: made }, page.warnings)
    } catch (e) {
      onFailed(String(e))
    }
  }

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(slidePrompt(text))
    setCopied(true)
  }
  const extras = [...new Set((page?.blocks ?? []).flatMap((b, i) => (b.extra && skipped.has(i) ? [b.extra] : [])))]

  const options: [Choice, string, string, IconName][] = [
    ['split', 'Del op i slides', kept.length ? `Bliver til ${kept.length} ${kept.length === 1 ? 'slide' : 'slides'}. Ret snittene på siden til venstre.` : 'Alt er udeladt. Tag mindst én del med.', 'split'],
    ['fit', 'Hele siden på ét slide', whole > 2560 ? 'Siden er lang, så teksten bliver meget lille.' : 'Alt bliver skaleret, så det kan ses på én gang.', 'slide'],
    ['scroll', 'Behold som side', 'Bliver til ét slide, du kan scrolle i, mens du præsenterer. Godt til en prototype.', 'prototype'],
    ['ai', 'Få en AI til at lave den om', 'Kopiér et prompt med koden, og sæt svaret ind her i Offstage.', 'ai'],
  ]

  if (code !== null) {
    return (
      <Dialog title="Det her er kildekode" onClose={onClose}>
        <p>Koden ligner React, Vue eller JavaScript. Den skal bygges, før den kan vises, så Offstage kan ikke lave slides af den direkte.</p>
        <p className="muted">Få en AI til at lave den om til HTML, og sæt svaret ind her i stedet.</p>
        <div className="row"><button className="primary" onClick={() => copy(code)}><Icon name="copy" />{copied ? 'Kopieret' : 'Kopiér prompt med koden'}</button></div>
      </Dialog>
    )
  }

  return (
    <Dialog title={page ? 'Siden er ikke lavet som slides' : exploring ? 'Ser slides og animationer igennem …' : 'Læser koden …'} onClose={onClose} className="importer">
      <div className="import-body" data-ready={!!page}>
        <div className="import-page" ref={box} data-choice={choice}>
          <iframe ref={element} title="Siden, der importeres" sandbox="allow-scripts" />
        </div>
        {page && (
          <div className="import-side">
            <p className="muted">Hvad skal der ske med den?</p>
            <div className="choices" role="radiogroup" aria-label="Hvad skal der ske med siden?">
              {options.map(([id, title, text, icon]) => (
                <label key={id} className={id === choice ? 'on' : ''}>
                  <input type="radio" name="import" checked={id === choice} onChange={() => setChoice(id)} />
                  <Icon name={icon} size={22} />
                  <span><strong>{title}</strong><br />{text}</span>
                </label>
              ))}
            </div>
            {choice === 'split' && extras.length > 0 && <p className="muted">{list(extras).replace(/^./, (c) => c.toUpperCase())} er udeladt på forhånd.</p>}
            <div className="row">
              {choice === 'ai'
                ? <button className="primary" onClick={() => copy(page.read.text)}><Icon name="copy" />{copied ? 'Kopieret' : 'Kopiér prompt'}</button>
                : <button className="primary" disabled={busy || (choice === 'split' && !kept.length)} onClick={finish}><Icon name="slides" />{choice === 'split' ? `Lav ${kept.length} slides` : 'Lav slide'}</button>}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
