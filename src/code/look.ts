import { chroma } from '../data/chart'
import { colorsIn, fontsIn, roles } from '../style/theme'
import type { Deck } from '../deck'

/** Navnene, koden kan bruge. Vises også i editoren. */
export const VARS = ['--bg', '--text', '--accent', '--accent-2', '--accent-3', '--font-heading', '--font-body']

const heads = (deck: Deck) => Object.values(deck.sources).map((s) => s.head).join('\n')
function valueOf(css: string, selector: RegExp, property: string) {
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1].split(',').some((s) => selector.test(s.trim()))) continue
    let value = rule[2].match(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;}]+)`, 'i'))?.[1] ?? ''
    for (let i = 0; i < 4 && /var\(/.test(value); i++) {
      value = value.replace(/var\(\s*(--[\w-]+)[^)]*\)/g, (_, name) => css.match(new RegExp(`${name}\\s*:\\s*([^;}]+)`))?.[1] ?? '')
    }
    value = value.replace(/!important/i, '').replace(/[<>{};]/g, '').trim()
    if (value) return value
  }
  return ''
}

/** Præsentationens farver og skrifttyper som CSS-variabler. Følger med, når stilen bliver skiftet. */
export function varsOf(deck: Deck) {
  const css = heads(deck).replace(/@font-face\s*{[^}]*}/g, '').replace(/<\/?style[^>]*>/gi, '\n')
  // Det, der står på siden selv, er sikrere end det, der bliver brugt mest. Det kan lige så godt være på et kort.
  const page = (property: string) => {
    const found = ['body', 'section', 'html', '.slide'].map((s) => valueOf(css, new RegExp(`^${s.replace('.', '\\.')}$`), property).match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/i)?.[0].toLowerCase()).find(Boolean)
    return found?.length === 4 ? `#${[...found.slice(1)].map((c) => c + c).join('')}` : found
  }
  const guess = roles(colorsIn(deck), page('background(?:-color)?'))
  const bg = guess.paper
  const ink = page('color') ?? guess.ink
  const accents = [...guess.accents, ...(chroma(guess.ink) >= 0.05 ? [guess.ink] : [])].filter((c) => c !== ink)
  const most = fontsIn(deck)[0]?.name
  const body = valueOf(css, /^(body|html|:root|section|\.slide|p)$/, 'font-family') || (most ? `"${most.replace(/["<>{};]/g, '')}", sans-serif` : 'system-ui, sans-serif')
  const heading = (valueOf(css, /(^|[\s>+~])h1$/, 'font-family') || valueOf(css, /(^|[\s>+~])h2$/, 'font-family')) || body
  const pick = (i: number) => accents[i] ?? accents[0] ?? ink
  return [bg, ink, pick(0), pick(1), pick(2), heading, body].map((v, i) => `${VARS[i]}:${v}`).join(';')
}
