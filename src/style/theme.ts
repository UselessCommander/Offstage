import { chroma, contrast, hue, lab, mix, unlab } from '../data/chart'
import type { Deck, Source } from '../deck'

/** En stil er farverne efter deres rolle, og eventuelt to skrifttyper. */
export type Theme = { name: string; paper: string; ink: string; accents: string[]; heading?: string; body?: string }

export const THEMES: Theme[] = [
  { name: 'Skov', paper: '#f7f6f0', ink: '#17211d', accents: ['#1f5c4a', '#e8a33d'] },
  { name: 'Nat', paper: '#12161f', ink: '#eef1f6', accents: ['#7cb3ff', '#ffb86b'] },
  { name: 'Ler', paper: '#f3ebe2', ink: '#2b1d18', accents: ['#b4532a', '#2f5d62'] },
  { name: 'Hav', paper: '#ffffff', ink: '#0d2136', accents: ['#0b63b5', '#18a999'] },
  { name: 'Blomme', paper: '#faf5fb', ink: '#2a1330', accents: ['#7b2d8b', '#e4683a'] },
  { name: 'Sort og hvid', paper: '#ffffff', ink: '#111111', accents: ['#111111', '#8a8a8a'] },
  { name: 'Kul', paper: '#1c1c1c', ink: '#f4f1ea', accents: ['#f2c230', '#e4572e'] },
  { name: 'Bær', paper: '#fff6f4', ink: '#33121b', accents: ['#c2255c', '#364fc7'] },
]
/** Hentes fra Google, første gang de bruges, og ligger så i præsentationen. */
export const GOOGLE = ['Albert Sans', 'Archivo', 'Bricolage Grotesque', 'Cormorant Garamond', 'DM Sans', 'DM Serif Display', 'Familjen Grotesk', 'Fraunces', 'IBM Plex Sans', 'Inter', 'Instrument Serif', 'Libre Baskerville', 'Lora', 'Manrope', 'Merriweather', 'Montserrat', 'Newsreader', 'Open Sans', 'Outfit', 'Playfair Display', 'Poppins', 'Public Sans', 'Roboto', 'Schibsted Grotesk', 'Source Serif 4', 'Space Grotesk', 'Syne', 'Work Sans']

// ---------- Find farver og skrifttyper i CSS og i style="" ----------

const COLOR = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3,4}\b|rgba?\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi
/** Et navn og en værdi, der slutter rigtigt. Så bliver "#fade {" i en selektor ikke til en farve. */
const DECLARATION = /([\w-]+)(\s*:\s*)([^;{}]+)(?=[;}]|$)/g

type Parsed = { hex: string; alpha: number }
function parse(token: string): Parsed | null {
  const t = token.toLowerCase()
  if (t === 'white') return { hex: '#ffffff', alpha: 1 }
  if (t === 'black') return { hex: '#000000', alpha: 1 }
  if (t[0] === '#') {
    const h = t.length < 6 ? [...t.slice(1)].map((c) => c + c).join('') : t.slice(1)
    return { hex: `#${h.slice(0, 6)}`, alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 }
  }
  const n = t.match(/[\d.]+%?/g)?.map((v) => (v.endsWith('%') ? (parseFloat(v) / 100) : Number(v))) ?? []
  if (n.length < 3 || n.slice(0, 3).some((v) => !(v >= 0 && v <= 255))) return null
  return { hex: `#${n.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`, alpha: n[3] ?? 1 }
}
const print = (hex: string, alpha: number) =>
  alpha >= 0.999 ? hex : `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${Math.round(alpha * 1000) / 1000})`

type Visit = (name: string, value: string) => string
/** Kører hen over alle steder, hvor der kan stå en farve eller skrifttype, og rører ikke almindelig tekst. */
function inCss(css: string, visit: Visit) {
  return css.replace(DECLARATION, (_, name, colon, value) => `${name}${colon}${/url\(/i.test(value) ? value : visit(name.toLowerCase(), value)}`)
}
function inHtml(html: string, visit: Visit) {
  return html
    .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, css, b) => a + inCss(css, visit) + b)
    .replace(/(\sstyle=")([^"]*)(")/gi, (_, a, css, b) => a + inCss(css.replace(/&quot;/g, '\''), visit) + b)
    .replace(/(\s(fill|stroke|stop-color|color|bgcolor)=")([^"]*)(")/gi, (_, a, name, value, b) => a + visit(name.toLowerCase(), value) + b)
    .replace(/(\sdata-chart=")([^"]*)(")/gi, (_, a, json, b) => a + json.replace(/(&quot;(?:base|accent|color)&quot;:&quot;)(#[0-9a-f]{6})/gi, (_m: string, k: string, c: string) => k + visit('chart', c)) + b)
}
function everywhere(deck: Deck, visit: Visit): Deck {
  const source = (s: Source): Source => ({ ...s, head: inHtml(s.head, visit), bodyAttrs: inHtml(s.bodyAttrs, visit), htmlAttrs: inHtml(s.htmlAttrs, visit), ...(s.page && { page: inHtml(s.page, visit) }) })
  return {
    ...deck,
    sources: Object.fromEntries(Object.entries(deck.sources).map(([id, s]) => [id, source(s)])),
    slides: deck.slides.map((s) => ({ ...s, html: inHtml(s.html, visit), before: inHtml(s.before, visit) })),
  }
}

export type Used = { hex: string; count: number; text: number; fill: number }
export function colorsIn(deck: Deck): Used[] {
  const used = new Map<string, Used>()
  everywhere(deck, (name, value) => {
    for (const token of value.match(COLOR) ?? []) {
      const c = parse(token)
      if (!c || !c.alpha) continue
      const u = used.get(c.hex) ?? { hex: c.hex, count: 0, text: 0, fill: 0 }
      u.count++
      if (/^(color|-webkit-text-fill-color)$|text|ink|fg/.test(name)) u.text++
      if (/^background|bg|paper|surface/.test(name)) u.fill++
      used.set(c.hex, u)
    }
    return value
  })
  return [...used.values()].sort((a, b) => b.count - a.count)
}
export function recolor(deck: Deck, map: (hex: string) => string): Deck {
  return everywhere(deck, (_, value) => value.replace(COLOR, (token) => {
    const c = parse(token)
    const next = c && map(c.hex)
    return !c || !next || next === c.hex ? token : print(next, c.alpha)
  }))
}

// ---------- Roller ----------

const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
/** Finder baggrund, tekst og de farver, der skiller sig ud. */
export function roles(used: Used[], shownPaper: string | undefined): Theme {
  const paper = shownPaper && /^#[0-9a-f]{6}$/i.test(shownPaper) ? shownPaper.toLowerCase() : [...used].sort((a, b) => b.fill - a.fill)[0]?.hex ?? '#ffffff'
  const readable = used.filter((u) => contrast(u.hex, paper) >= 4.5)
  const ink = [...readable].sort((a, b) => b.text - a.text || contrast(b.hex, paper) - contrast(a.hex, paper))[0]?.hex ?? (contrast('#ffffff', paper) > 4.5 ? '#ffffff' : '#111111')
  const accents: string[] = []
  for (const u of used) {
    if (u.hex === paper || u.hex === ink || chroma(u.hex) < 0.05) continue
    if (accents.every((a) => Math.abs(((hue(a) - hue(u.hex) + 540) % 360) - 180) > 28)) accents.push(u.hex)
  }
  return { name: '', paper, ink, accents: accents.slice(0, 4) }
}
const light = (hex: string) => lab(hex)[0]
/** Er der flere farver end i den nye stil, bliver de ekstra lyse eller mørke udgaver, så de stadig kan skelnes. */
const shade = (accent: string, like: string) => {
  const [L, a, b] = lab(accent)
  const wanted = Math.abs(light(like) - L) > 0.12 ? light(like) : L > 0.6 ? L - 0.2 : L + 0.2
  return unlab([wanted, a * 0.85, b * 0.85])
}
/** Hver farve får sin plads i den nye stil. Lyse og mørke udgaver af en farve bliver ved med at være det. */
export function mapping(from: Theme, to: Theme) {
  const exact = new Map([[from.paper, to.paper], [from.ink, to.ink], ...from.accents.map((a, i): [string, string] => [a, i < to.accents.length ? to.accents[i] : shade(to.accents[i % to.accents.length], a)])])
  const known = new Map<string, string>()
  return (hex: string) => {
    let next = exact.get(hex) ?? known.get(hex)
    if (next) return next
    const near = from.accents.filter(() => chroma(hex) >= 0.03).map((a) => [a, Math.abs(((hue(a) - hue(hex) + 540) % 360) - 180)] as const).sort((a, b) => a[1] - b[1])[0]
    if (near && near[1] < 40) {
      // Samme afstand til den nye farve i lys og styrke.
      const [accent, target] = [near[0], exact.get(near[0])!]
      const [L, a, b] = lab(target)
      const power = Math.min(1.3, chroma(hex) / Math.max(0.02, chroma(accent)))
      next = unlab([Math.min(0.99, Math.max(0.08, L + light(hex) - light(accent))), a * power, b * power])
    } else {
      const span = light(from.ink) - light(from.paper) || 1
      next = mix(to.paper, to.ink, Math.min(1, Math.max(0, (light(hex) - light(from.paper)) / span)))
    }
    known.set(hex, next)
    return next
  }
}
export const similar = (a: Theme, b: Theme) => apart(a.paper, b.paper) < 0.03 && apart(a.ink, b.ink) < 0.05 && !!a.accents[0] && !!b.accents[0] && apart(a.accents[0], b.accents[0]) < 0.05

// ---------- Skrifttyper ----------

const GENERIC = /^(inherit|initial|unset|serif|sans-serif|monospace|system-ui|ui-[\w-]+|-apple-system|blinkmacsystemfont|cursive|var\(.*)$/i
const first = (value: string) => value.split(',')[0].trim().replace(/^['"]|['"]$/g, '').replace(/&quot;/g, '')
const isFamily = (name: string, value: string) => name === 'font-family' || (/^--.*(font|serif|sans|heading|display|body)/.test(name) && value.includes(',') && !/\d/.test(value))
export function fontsIn(deck: Deck): { name: string; count: number }[] {
  const used = new Map<string, number>()
  const heads = { ...deck, sources: Object.fromEntries(Object.entries(deck.sources).map(([id, s]) => [id, { ...s, head: s.head.replace(/@font-face\s*{[^}]*}/g, '') }])) }
  everywhere(heads, (name, value) => {
    const family = isFamily(name, value) ? first(value) : ''
    if (family && !/^(inherit|initial|unset|var\()/i.test(family)) used.set(family, (used.get(family) ?? 0) + 1)
    return value
  })
  return [...used].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}
export function refont(deck: Deck, from: string, to: string): Deck {
  const google = GOOGLE.includes(to)
  const next = everywhere(deck, (name, value) => {
    if (!isFamily(name, value) || first(value).toLowerCase() !== from.toLowerCase()) return value
    const rest = value.split(',').slice(1).join(',').trim()
    return `${GENERIC.test(to) ? to : `'${to}'`}, ${rest || 'sans-serif'}`
  })
  if (!google) return next
  // Skrifttypen selv står i @font-face og bliver hentet ned af appen bagefter.
  const link = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${to.replace(/ /g, '+')}:wght@400;500;600;700&amp;display=swap">`
  const has = (s: Source) => s.head.includes(`family=${to.replace(/ /g, '+')}:`) || new RegExp(`@font-face[^}]*font-family:\\s*['"]?${to}['"]?`, 'i').test(s.head)
  return { ...next, sources: Object.fromEntries(Object.entries(next.sources).map(([id, s]) => [id, has(s) ? s : { ...s, head: `${link}${s.head}` }])) }
}
