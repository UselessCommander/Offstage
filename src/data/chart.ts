import { format, type Question, type View } from './survey'

/** Det, et diagram på et slide husker. Der er kun optællinger, aldrig enkelte svar. */
export type Chart = Omit<Question, 'parts' | 'split'> & {
  set: string
  /** Baggrunden bag diagrammet, så farverne kan ses. */
  base: string
  accent: string
}

// ---------- Farver ----------

type Rgb = [number, number, number]
const parse = (hex: string): Rgb => {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255 || 0) as Rgb
}
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** OKLab, så en blanding midt mellem to farver også ser ud til at ligge midt imellem. */
export const lab = (hex: string): Rgb => {
  const [r, g, b] = parse(hex).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
export const unlab = ([L, a, b]: Rgb) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
  return `#${rgb.map((v) => Math.round(Math.max(0, Math.min(1, gamma(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('')}`
}
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [lab(a), lab(b)]
  return unlab(x.map((v, i) => v + (y[i] - v) * t) as Rgb)
}
export const chroma = (hex: string) => Math.hypot(lab(hex)[1], lab(hex)[2])
export const hue = (hex: string) => ((Math.atan2(lab(hex)[2], lab(hex)[1]) * 180) / Math.PI + 360) % 360

const isDark = (base: string) => luminance(base) < 0.2
/** Slidets egen farve, hvis en af dem kan ses. Ellers en neutral blå. */
export function accentFor(palettes: string[][], base: string) {
  for (const palette of palettes) {
    const usable = palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c) && chroma(c) > 0.06 && contrast(c, base) >= 2)
    if (usable.length) return usable.sort((a, b) => chroma(b) - chroma(a))[0]
  }
  return isDark(base) ? '#5aa2f0' : '#2a6fc9'
}
const ink = (base: string) => (contrast('#ffffff', base) > contrast('#14181a', base) ? '#ffffff' : '#14181a')
const gray = (base: string, t = 0.72) => mix(ink(base), base, t)

/** Fra tydelig til svag i samme farve. Det svageste trin kan stadig ses på baggrunden. */
export function ramp(accent: string, base: string, count: number): string[] {
  if (count < 2) return [accent]
  let end = 0.78
  while (end > 0.3 && contrast(mix(accent, base, end), base) < 1.6) end -= 0.03
  return Array.from({ length: count }, (_, i) => mix(accent, base, (end * i) / (count - 1)))
}
/** Modpolen skal kunne skelnes fra slidets farve, også af farveblinde. */
export function opposite(accent: string, base: string) {
  const h = hue(accent)
  const visible = (pole: string) => {
    for (let i = 0; i < 12 && contrast(pole, base) < 3; i++) pole = mix(pole, ink(base), 0.12)
    return pole
  }
  const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
  const first = visible(h > 110 && h < 200 ? '#8e4ec6' : h >= 200 && h < 330 ? '#d9771f' : '#2f74c0')
  if (chroma(base) < 0.08 || (apart(first, base) > 0.3 && apart(first, accent) > 0.2)) return first
  // På en stærkt farvet baggrund forsvinder en modpol i samme tone.
  return ['#f2b134', '#d9771f', '#2f74c0', '#8e4ec6'].map(visible).sort((x, y) => Math.min(apart(y, base), apart(y, accent)) - Math.min(apart(x, base), apart(x, accent)))[0]
}
function colorsFor(c: Chart): string[] {
  const { labels, middle, ordered, view } = c
  const rest = labels.map((l) => /^(ved ikke|ved det ikke|jeg ved|ikke relevant|ønsker ikke|vil ikke|andet|andre)/i.test(l))
  if (view.highlight >= 0) return labels.map((_, i) => (i === view.highlight ? c.accent : gray(c.base)))
  const main = labels.flatMap((_, i) => (rest[i] ? [] : [i]))
  const out = labels.map(() => gray(c.base, 0.86))
  if (middle >= 0) {
    // To farver ud fra midten og en grå i midten.
    const neutral = main.filter((i) => /^(hverken|neutral|neither|middel|midt|både|ingen holdning)/i.test(labels[i]))
    const up = main.filter((i) => i < middle && !neutral.includes(i))
    const down = main.filter((i) => i >= middle && !neutral.includes(i))
    const arm = (color: string, n: number) => Array.from({ length: n }, (_, i) => mix(color, c.base, n > 1 ? (0.5 * i) / (n - 1) : 0.15))
    arm(c.accent, up.length).forEach((color, i) => { out[up[i]] = color })
    arm(opposite(c.accent, c.base), down.length).reverse().forEach((color, i) => { out[down[i]] = color })
    neutral.forEach((i) => { out[i] = gray(c.base, 0.74) })
  } else if (ordered || c.type === 'scale') {
    ramp(c.accent, c.base, main.length).forEach((color, i) => { out[main[c.type === 'scale' ? main.length - 1 - i : i]] = color })
  } else {
    // Uden rækkefølge må farverne ikke ligne en. Den første står frem, og resten er grå toner.
    main.forEach((index, i) => { out[index] = i ? gray(c.base, 0.5 + (0.32 * (i - 1)) / Math.max(1, main.length - 2)) : c.accent })
  }
  return out
}

// ---------- Tegning ----------

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const percent = (count: number, n: number) => (n ? Math.round((count / n) * 100) : 0)
const ROUND = '.16em'

function legend(labels: string[], colors: string[], extra: (i: number) => string) {
  return `<div style="display:flex;flex-wrap:wrap;gap:.35em 1.3em;font-size:.82em">${labels.map((l, i) =>
    `<span style="display:inline-flex;align-items:baseline;gap:.45em"><span style="flex:none;width:.8em;height:.8em;border-radius:.16em;background:${colors[i]}"></span><span>${esc(l)}${extra(i)}</span></span>`).join('')}</div>`
}
/** Delene af en helhed. Tallet står kun i de stykker, hvor der er plads: ellers ryger det ned på næste linje, som er skjult. */
function segments(counts: number[], n: number, colors: string[], show: (count: number) => string, height: string, least: number, part = -1) {
  const parts = counts.flatMap((count, i) => (count ? [`<div style="flex:${count} 0 0;min-width:0;display:flex;flex-wrap:wrap;justify-content:center;overflow:hidden;background:${colors[i]};color:${ink(colors[i])};border-radius:${ROUND};font-weight:600;white-space:nowrap">${count / n >= least ? `<i style="width:0;height:100%"></i><span style="height:100%;display:grid;place-items:center;padding:0 .15em">${show(count)}</span>` : ''}</div>`] : []))
  return `<div${part < 0 ? '' : ` data-part="${part}"`} style="display:flex;gap:3px;height:${height}">${parts.join('')}</div>`
}

export function chartInner(c: Chart): string {
  const { labels, counts, n, view, type } = c
  const count = (value: number) => format(value, type === 'values' ? 1 : 0)
  const show = (value: number, of = n) => (view.unit === 'percent' && type !== 'values' ? `${percent(value, of)} %` : count(value))
  const most = Math.max(...counts, 0) || 1
  const lit = (i: number) => (view.highlight < 0 || view.highlight === i ? c.accent : gray(c.base, 0.62))
  const title = view.showTitle ? `<div style="font-weight:600;font-size:1.12em;margin-bottom:.75em;text-wrap:balance">${esc(c.title)}</div>` : ''
  const negative = Math.min(...counts) < 0
  let body = ''

  if (view.kind === 'stacked' && c.items && c.table && c.ns) {
    const colors = colorsFor(c)
    const { table, ns } = c
    body = `${legend(labels, colors, () => '')}<div style="display:grid;grid-template-columns:minmax(0,38%) minmax(0,1fr);gap:.55em .9em;align-items:center;margin-top:.9em">${c.items.map((item, r) =>
      `<div data-part="${r}" style="line-height:1.2">${esc(item)}</div>${segments(table[r], ns[r] || 1, colors, (v) => show(v, ns[r]), '1.5em', 0.04, r)}`).join('')}</div>`
  } else if (view.kind === 'split') {
    const colors = colorsFor(c)
    const least = 0.07
    body = `${segments(counts, n || 1, colors, (v) => show(v), '2em', least)}<div style="height:.7em"></div>${legend(labels, colors, (i) => (counts[i] && counts[i] / n >= least ? '' : ` (${show(counts[i])})`))}`
  } else if (view.kind === 'number') {
    const i = view.highlight >= 0 ? view.highlight : 0
    body = `<div style="display:flex;align-items:center;gap:.9em;flex-wrap:wrap"><div style="font-size:4.6em;font-weight:700;line-height:1;letter-spacing:-.03em">${show(counts[i] ?? 0).replace(' ', '&nbsp;')}</div><div style="flex:1;min-width:6em;font-size:1.25em;line-height:1.25">${esc(labels[i] ?? '')}</div></div>`
  } else if (view.kind === 'columns' && !negative) {
    body = `<div style="display:grid;grid-template-columns:repeat(${labels.length},minmax(0,1fr));column-gap:.35em"><div style="grid-column:1/-1;display:grid;grid-template-columns:subgrid;height:8.5em;align-items:end;border-bottom:1.5px solid color-mix(in srgb,currentColor 45%,transparent)">${counts.map((v, i) =>
      `<div data-part="${i}" style="height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center"><span style="font-variant-numeric:tabular-nums;margin-bottom:.2em">${show(v)}</span><div style="width:min(2.6em,72%);height:${((v / most) * 82).toFixed(2)}%;border-radius:${ROUND} ${ROUND} 0 0;background:${lit(i)}"></div></div>`).join('')}</div>${labels.map((l, i) =>
      `<div data-part="${i}" style="text-align:center;font-size:.86em;line-height:1.2;padding-top:.45em;overflow-wrap:break-word;hyphens:auto">${esc(l)}</div>`).join('')}</div>`
  } else {
    const long = Math.max(...labels.map((l) => l.length))
    body = `<div style="display:grid;grid-template-columns:fit-content(${long > 28 ? 46 : 38}%) minmax(0,1fr);gap:.5em .9em;align-items:center">${labels.map((l, i) =>
      `<div data-part="${i}" style="line-height:1.2${view.highlight === i ? ';font-weight:600' : ''}">${esc(l)}</div><div data-part="${i}" style="display:flex;align-items:center;gap:.5em"><div style="width:calc((100% - 4.4em) * ${(Math.max(0, counts[i]) / most).toFixed(4)});min-width:${counts[i] ? '2px' : '0'};height:1em;border-radius:0 ${ROUND} ${ROUND} 0;background:${lit(i)}"></div><span style="font-variant-numeric:tabular-nums;white-space:nowrap">${show(counts[i])}</span></div>`).join('')}</div>`
  }

  const answers = c.type === 'matrix' && c.ns && new Set(c.ns).size > 1 ? `${format(Math.min(...c.ns))}–${format(Math.max(...c.ns))} svar` : `${format(n)} svar`
  const foot = view.showN && type !== 'values' ? `<div style="margin-top:.9em;font-size:.74em;opacity:.72">${answers}${type === 'multi' ? ' · flere svar muligt' : ''}</div>` : ''
  return title + body + foot
}

/** Bliver læst op og bruges som navn. Alle tal er med, også dem der ikke er plads til. */
export function chartLabel(c: Chart): string {
  const one = (counts: number[], n: number) => c.labels.map((l, i) => `${l} ${c.view.unit === 'percent' && c.type !== 'values' ? `${percent(counts[i], n)} %` : format(counts[i])}`).join(', ')
  return `${c.title}. ${c.items && c.table && c.ns ? c.items.map((item, r) => `${item}: ${one(c.table![r], c.ns![r])}`).join('. ') : one(c.counts, c.n)}`
}

export const makeChart = (set: string, q: Question, palettes: string[][], base: string): Chart => {
  const { parts: _parts, split: _split, ...rest } = q
  return { ...rest, set, base, accent: q.view.color || accentFor(palettes, base) }
}
export const restyle = (c: Chart, view: Partial<View>): Chart => {
  const next = { ...c.view, ...view }
  return { ...c, view: next, accent: view.color || c.accent }
}
/** Nye tal på et diagram, der allerede ligger på et slide. Udseendet bliver stående. */
export function renew(c: Chart, q: Question): Chart {
  const { parts: _parts, split: _split, view: _view, title: _title, ...numbers } = q
  const highlight = c.view.highlight < 0 ? -1 : q.labels.indexOf(c.labels[c.view.highlight])
  return { ...c, ...numbers, title: c.title, view: { ...c.view, highlight } }
}

export function chartHtml(c: Chart, style: string): string {
  return `<div data-chart="${esc(JSON.stringify(c))}" role="img" aria-label="${esc(chartLabel(c))}" style="${style}">${chartInner(c)}</div>`
}
export function readChart(json: string | null | undefined): Chart | null {
  try {
    const c = JSON.parse(json ?? '') as Chart
    return c && Array.isArray(c.labels) && Array.isArray(c.counts) && c.view ? c : null
  } catch { return null }
}
