import { convertFileSrc } from '@tauri-apps/api/core'
import { sfSteps } from '../src-tauri/src/steps.js'

export type Source = { htmlAttrs: string; bodyAttrs: string; head: string; scripts: string; page?: string }
/** Slidet hører til et importeret oplæg, hvis egen kode kører under præsentationen. */
export type Own = { at: number; key: string; presses: number; steps: number; class: string; mark: string; off?: boolean }
export type Margin = { x: number; y: number; on: boolean }
/** Bunden på alle slides. */
export type Footer = { text: string; number: boolean; date: boolean; skip: boolean }
export type Comment = { id: string; to?: string; author: string; text: string; at: number; done?: boolean }
export type Transition = 'fade' | 'push' | 'morph'
/** Kode til et element. `start` bruges kun på almindelige elementer. */
export type Code = { html: string; css: string; js: string; start?: string }
/** Farver og skrifttyper til koden, og om den må køre. Regnes ud i editoren og sendes kun med til Rust. */
export type Look = { vars: string; run: boolean }
export type Slide = { id: string; source: string; notes: string; before: string; after: string; html: string; width?: number; scroll?: boolean; hidden?: boolean; bare?: boolean; transition?: string; own?: Own; comments?: Comment[]; codes?: Record<string, Code> }
export type Deck = { version: number; title: string; sources: Record<string, Source>; slides: Slide[]; minutes?: number; margin?: Margin; footer?: Footer; look?: Look }

const origin = convertFileSrc('', 'slide')

function hash(text: string) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Det udseende, Rust har fået sammen med præsentationen. */
export const sentLooks = new WeakMap<Deck, Look>()
export const hasCode = (slide: Slide) => !!slide.codes && Object.keys(slide.codes).length > 0
export const hasCodes = (deck: Deck) => deck.slides.some(hasCode)

/** Slidets bredde i CSS-pixels. Højden følger af 16:9. */
export const widthOf = (url: string) => Number(url.match(/[?&]w=(\d+)/)?.[1]) || 1920
export const heightFor = (width: number) => Math.floor((width * 9 + 8) / 16)
/** Det, der står i bunden af et slide, eller null. Regnes ud på samme måde i Rust. */
export function footOf(deck: Deck, slide: Slide) {
  const at = deck.slides.findIndex((s) => s.id === slide.id)
  if (!deck.footer || slide.bare || (deck.footer.skip && at === 0)) return null
  const { text, date, number } = deck.footer
  return { text, date, number: number ? at + 1 : null }
}
const shape = (slide: Slide) => `${slide.width ? `&w=${slide.width}` : ''}${slide.scroll ? '&scroll' : ''}`

/** Adressen ændrer sig kun, når indholdet gør, så uændrede slides ikke genindlæses. */
export function slideUrl(deck: Deck, slide: Slide, still = false) {
  const source = deck.sources[slide.source]
  const look = hasCode(slide) ? JSON.stringify([slide.codes, deck.look ?? sentLooks.get(deck)]) : ''
  const version = hash(slide.html + slide.before + source.head + source.scripts + look + (deck.footer ? JSON.stringify(footOf(deck, slide)) : '') + (slide.own ? JSON.stringify(slide.own) + (source.page?.length ?? 0) : ''))
  return `${origin}s/${slide.source}/r/r/r/r/__slide-${slide.id}.html?v=${version}${shape(slide)}${still ? '&still' : hasCode(slide) ? '&run' : ''}`
}
/** Som publikum ser det: det, der venter på et klik, er skjult, til slidet får besked. */
export const stepUrl = (deck: Deck, slide: Slide) => `${slideUrl(deck, slide)}&steps`
/** Klik, som det importerede oplæg selv bruger på slidet. De kommer først. */
export const ownSteps = (slide: Slide) => (slide.own && !slide.own.off ? slide.own.steps : 0)
export const countSteps = (slide: Slide) => ownSteps(slide) + (slide.html.includes('data-step') ? sfSteps(new DOMParser().parseFromString(slide.html, 'text/html').body).length : 0)

/** Første slide fra en fil eller skabelon, der ikke er åben. */
export const previewUrl = (kind: string, id: string, [source, slide, width]: [string, string, number | null], version: number) =>
  `${origin}p/${kind}/${id}/${source}/r/r/r/r/__slide-${slide}.html?v=${version}${width ? `&w=${width}` : ''}`

/** Lærredet indlæses kun én gang pr. slide. Ændringer sendes som beskeder. */
export function editUrl(deck: Deck, slide: Slide) {
  const version = hash(slide.before + deck.sources[slide.source].head)
  return `${origin}s/${slide.source}/r/r/r/r/__slide-${slide.id}.html?v=${version}${shape(slide)}&edit`
}

/** En besked til et slide, der vises i vinduet. */
export const tellSlide = (id: string, message: Record<string, unknown>) =>
  document.querySelectorAll<HTMLIFrameElement>(`iframe[src*="__slide-${id}.html"]`).forEach((f) => f.contentWindow?.postMessage(message, '*'))

export const formatTime = (ms: number) => {
  const total = Math.floor(Math.abs(ms) / 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const rest = `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`
  return hours ? `${hours}:${rest}` : rest
}
