import { convertFileSrc } from '@tauri-apps/api/core'

export type Source = { htmlAttrs: string; bodyAttrs: string; head: string; scripts: string }
export type Slide = { id: string; source: string; notes: string; before: string; after: string; html: string }
export type Deck = { version: number; title: string; sources: Record<string, Source>; slides: Slide[] }

const origin = convertFileSrc('', 'slide')

function hash(text: string) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Adressen ændrer sig kun, når indholdet gør, så uændrede slides ikke genindlæses. */
export function slideUrl(deck: Deck, slide: Slide, still = false) {
  const source = deck.sources[slide.source]
  const version = hash(slide.html + slide.before + source.head + source.scripts)
  return `${origin}s/${slide.source}/r/r/r/r/__slide-${slide.id}.html?v=${version}${still ? '&still' : ''}`
}

/** Første slide fra en fil eller skabelon, der ikke er åben. */
export const previewUrl = (kind: string, id: string, [source, slide]: [string, string], version: number) =>
  `${origin}p/${kind}/${id}/${source}/r/r/r/r/__slide-${slide}.html?v=${version}`

/** Lærredet indlæses kun én gang pr. slide. Ændringer sendes som beskeder. */
export function editUrl(deck: Deck, slide: Slide) {
  const version = hash(slide.before + deck.sources[slide.source].head)
  return `${origin}s/${slide.source}/r/r/r/r/__slide-${slide.id}.html?v=${version}&edit`
}

export const formatTime = (ms: number) => {
  const total = Math.floor(ms / 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(total / 3600)
  const rest = `${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`
  return hours ? `${hours}:${rest}` : rest
}
