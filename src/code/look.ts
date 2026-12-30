import { colorsIn, fontsIn, roles } from '../style/theme'
import type { Deck } from '../deck'

/** Navnene, koden kan bruge. Vises også i editoren. */
export const VARS = ['--bg', '--text', '--accent', '--accent-2', '--accent-3', '--font-heading', '--font-body']

const heads = (deck: Deck) => Object.values(deck.sources).map((s) => s.head).join('\n')
function fontOf(css: string, selector: RegExp) {
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1].split(',').some((s) => selector.test(s.trim()))) continue
    let value = rule[2].match(/(?:^|[;\s])font-family\s*:\s*([^;}]+)/i)?.[1] ?? ''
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
  const { paper: bg, ink, accents } = roles(colorsIn(deck), undefined)
  const css = heads(deck).replace(/@font-face\s*{[^}]*}/g, '').replace(/<\/?style[^>]*>/gi, '\n')
  const most = fontsIn(deck)[0]?.name
  const body = fontOf(css, /^(body|html|:root|section|\.slide|p)$/) || (most ? `"${most.replace(/["<>{};]/g, '')}", sans-serif` : 'system-ui, sans-serif')
  const heading = fontOf(css, /^(h1|h2|section h1|\.slide h1)$/) || body
  const pick = (i: number) => accents[i] ?? accents[0] ?? ink
  return [bg, ink, pick(0), pick(1), pick(2), heading, body].map((v, i) => `${VARS[i]}:${v}`).join(';')
}
