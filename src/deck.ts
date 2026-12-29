import { convertFileSrc } from '@tauri-apps/api/core'

export type Source = { htmlAttrs: string; bodyAttrs: string; head: string; scripts: string }
export type Slide = { id: string; source: string; notes: string; before: string; after: string; html: string; width?: number; scroll?: boolean }
export type Deck = { version: number; title: string; sources: Record<string, Source>; slides: Slide[] }

const origin = convertFileSrc('', 'slide')

function hash(text: string) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Slidets bredde i CSS-pixels. Højden følger af 16:9. */
export const widthOf = (url: string) => Number(url.match(/[?&]w=(\d+)/)?.[1]) || 1920
export const heightFor = (width: number) => Math.floor((width * 9 + 8) / 16)
const shape = (slide: Slide) => `${slide.width ? `&w=${slide.width}` : ''}${slide.scroll ? '&scroll' : ''}`

/** Adressen ændrer sig kun, når indholdet gør, så uændrede slides ikke genindlæses. */
export function slideUrl(deck: Deck, slide: Slide, still = false) {
  const source = deck.sources[slide.source]
  const version = hash(slide.html + slide.before + source.head + source.scripts)
  return `${origin}s/${slide.source}/r/r/r/r/__slide-${slide.id}.html?v=${version}${shape(slide)}${still ? '&still' : ''}`
}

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
  const total = Math.floor(ms / 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const rest = `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`
  return hours ? `${hours}:${rest}` : rest
}
