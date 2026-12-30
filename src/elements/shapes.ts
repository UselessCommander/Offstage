import { contrast, mix } from '../data/chart'

const box = 'position:absolute;margin:0;'
export type Colors = { accent: string; second: string; ink: string; paper: string }
const on = (color: string) => (contrast('#ffffff', color) >= 3 ? '#ffffff' : '#14181a')

/** Former er bokse med en maske, så de kan strækkes, farves og have tekst i sig. */
type Shape = { id: string; name: string; w: number; h: number; clip?: string; css?: string; ink?: boolean }
export const SHAPES: Shape[] = [
  { id: 'rectangle', name: 'Rektangel', w: 480, h: 300 },
  { id: 'rounded', name: 'Afrundet', w: 480, h: 300, css: 'border-radius:36px' },
  { id: 'circle', name: 'Cirkel', w: 360, h: 360, css: 'border-radius:50%' },
  { id: 'triangle', name: 'Trekant', w: 380, h: 330, clip: '50% 0,100% 100%,0 100%' },
  { id: 'diamond', name: 'Rombe', w: 360, h: 360, clip: '50% 0,100% 50%,50% 100%,0 50%' },
  { id: 'hexagon', name: 'Sekskant', w: 400, h: 346, clip: '25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%' },
  { id: 'octagon', name: 'Ottekant', w: 360, h: 360, clip: '30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%' },
  { id: 'parallelogram', name: 'Skrå boks', w: 480, h: 260, clip: '18% 0,100% 0,82% 100%,0 100%' },
  { id: 'star', name: 'Stjerne', w: 380, h: 362, clip: '50% 0,61.8% 38.2%,100% 38.2%,69.1% 61.8%,80.9% 100%,50% 76.4%,19.1% 100%,30.9% 61.8%,0 38.2%,38.2% 38.2%' },
  { id: 'plus', name: 'Kryds', w: 340, h: 340, clip: '34% 0,66% 0,66% 34%,100% 34%,100% 66%,66% 66%,66% 100%,34% 100%,34% 66%,0 66%,0 34%,34% 34%' },
  { id: 'speech', name: 'Taleboble', w: 520, h: 340, clip: '0 0,100% 0,100% 78%,34% 78%,18% 100%,20% 78%,0 78%' },
  { id: 'half', name: 'Halvcirkel', w: 440, h: 220, css: 'border-radius:999px 999px 0 0' },
]
export const LINES: Shape[] = [
  { id: 'line', name: 'Linje', w: 600, h: 6, ink: true },
  { id: 'dashed', name: 'Stiplet linje', w: 600, h: 6, ink: true, css: 'dashed' },
  { id: 'arrow', name: 'Pil', w: 420, h: 90, ink: true, clip: '0 38%,76% 38%,76% 0,100% 50%,76% 100%,76% 62%,0 62%' },
  { id: 'thin', name: 'Tynd pil', w: 520, h: 40, ink: true, clip: '0 42%,95% 42%,91% 0,93.5% 0,100% 50%,93.5% 100%,91% 100%,95% 58%,0 58%' },
  { id: 'both', name: 'Dobbeltpil', w: 480, h: 90, ink: true, clip: '0 50%,18% 0,18% 38%,82% 38%,82% 0,100% 50%,82% 100%,82% 62%,18% 62%,18% 100%' },
  { id: 'chevron', name: 'Vinkel', w: 220, h: 300, clip: '0 0,62% 0,100% 50%,62% 100%,0 100%,38% 50%' },
  { id: 'step', name: 'Trin', w: 460, h: 180, clip: '0 0,88% 0,100% 50%,88% 100%,0 100%,12% 50%' },
  { id: 'corner', name: 'Hjørnepil', w: 320, h: 300, ink: true, clip: '0 0,16% 0,16% 72%,72% 72%,72% 56%,100% 80%,72% 100%,72% 88%,0 88%' },
]
export function shapeHtml(s: Shape, { accent, ink }: Colors) {
  const color = s.ink ? ink : accent
  const look = s.css === 'dashed' ? `background:repeating-linear-gradient(90deg,${color} 0 24px,#0000 24px 40px)` : `background:${color}${s.css ? `;${s.css}` : ''}`
  return `<div style="${box}width:${s.w}px;height:${s.h}px;${s.clip ? `clip-path:polygon(${s.clip});` : ''}${look}"></div>`
}

// ---------- Færdige opstillinger. Alt er almindelige elementer, der kan rettes enkeltvis ----------

const text = (value: string, css: string, tag = 'p') => `<${tag} style="${box}${css}">${value}</${tag}>`
const at = (x: number, y: number, w: number, h?: number) => `left:${x}px;top:${y}px;width:${w}px;${h ? `height:${h}px;` : ''}`
const label = (value: string, size = 34, more = '') => `<p style="margin:0;font-size:${size}px;line-height:1.2;font-weight:600;${more}">${value}</p>`
const middle = 'display:grid;place-content:center;text-align:center;'

export const LAYOUTS: { id: string; name: string; make: (c: Colors) => string }[] = [
  {
    id: 'process', name: 'Proces',
    make: (c) => [0, 1, 2, 3].map((i) => {
      const color = mix(c.accent, c.paper, i * 0.16)
      return `<div style="${box}${at(130 + i * 415, 420, 440, 170)}${middle}clip-path:polygon(${i ? '0 0,88% 0,100% 50%,88% 100%,0 100%,12% 50%' : '0 0,88% 0,100% 50%,88% 100%,0 100%'});background:${color};color:${on(color)}">${label(`Trin ${i + 1}`, 38)}</div>`
        + text('Skriv kort, hvad der sker her', `${at(150 + i * 415, 625, 350)}font-size:30px;line-height:1.35`)
    }).join(''),
  },
  {
    id: 'timeline', name: 'Tidslinje',
    make: (c) => `<div style="${box}${at(160, 537, 1600, 6)}background:${mix(c.ink, c.paper, 0.65)}"></div>` + [0, 1, 2, 3, 4].map((i) =>
      `<div style="${box}${at(160 + i * 393, 526, 28, 28)}border-radius:50%;background:${c.accent}"></div>`
      + text(String(2023 + i), `${at(160 + i * 393, 430, 300)}font-size:52px;line-height:1.1;font-weight:700`)
      + text('Hvad skete der?', `${at(160 + i * 393, 590, 300)}font-size:30px;line-height:1.35`)).join(''),
  },
  {
    id: 'numbers', name: 'Nøgletal',
    make: (c) => ['72 %', '3 ud af 4', '18 min.'].map((n, i) =>
      text(n, `${at(150 + i * 560, 390, 520)}font-size:116px;line-height:1.05;font-weight:700;letter-spacing:-2px;color:${c.accent}`)
      + text('Forklar tallet med én sætning', `${at(150 + i * 560, 550, 430)}font-size:34px;line-height:1.35`)).join(''),
  },
  {
    id: 'compare', name: 'Før og efter',
    make: (c) => [['Før', mix(c.ink, c.paper, 0.9)], ['Efter', c.accent]].map(([name, color], i) =>
      `<div style="${box}${at(150 + i * 830, 270, 790, 620)}padding:56px 60px;box-sizing:border-box;border-radius:20px;background:${color};color:${on(color)}"><h2 style="margin:0 0 30px;font-size:60px;line-height:1.1">${name}</h2><ul style="margin:0;padding-left:1.1em;font-size:36px;line-height:1.6"><li>Første punkt</li><li>Andet punkt</li><li>Tredje punkt</li></ul></div>`).join(''),
  },
  {
    id: 'matrix', name: '2 × 2',
    make: (c) => ['Gør det først', 'Planlæg det', 'Gør det hurtigt', 'Lad det ligge'].map((name, i) => {
      const color = i ? mix(c.accent, c.paper, [0, 0.45, 0.62, 0.84][i]) : c.accent
      return `<div style="${box}${at(480 + (i % 2) * 500, 190 + Math.floor(i / 2) * 360, 484, 344)}${middle}border-radius:12px;background:${color};color:${on(color)}">${label(name, 38)}</div>`
    }).join('') + text('Lille indsats', `${at(480, 910, 484)}font-size:30px;text-align:center`) + text('Stor indsats', `${at(980, 910, 484)}font-size:30px;text-align:center`)
      + text('Stor effekt', `${at(200, 340, 250)}font-size:30px;text-align:right`) + text('Lille effekt', `${at(200, 700, 250)}font-size:30px;text-align:right`),
  },
  {
    id: 'pyramid', name: 'Pyramide',
    make: (c) => ['Vision', 'Strategi', 'Projekter', 'Hverdag'].map((name, i) => {
      const [w, inset] = [260 + i * 260, 130]
      const color = mix(c.accent, c.paper, i * 0.17)
      const cut = (inset / w) * 100
      return `<div style="${box}${at(960 - w / 2, 180 + i * 190, w, 180)}${middle}clip-path:polygon(${i ? `${cut}% 0,${100 - cut}% 0,` : '50% 0,'}100% 100%,0 100%);background:${color};color:${on(color)}">${label(name, i ? 38 : 32, i ? '' : 'padding-top:70px')}</div>`
    }).join(''),
  },
  {
    id: 'funnel', name: 'Tragt',
    make: (c) => ['Ser det', 'Overvejer det', 'Prøver det', 'Bliver ved'].map((name, i) => {
      const w = 1240 - i * 250
      const cut = (112 / w) * 100
      const color = mix(c.accent, c.paper, (3 - i) * 0.17)
      return `<div style="${box}${at(960 - w / 2, 190 + i * 185, w, 172)}${middle}clip-path:polygon(0 0,100% 0,${100 - cut}% 100%,${cut}% 100%);background:${color};color:${on(color)}">${label(name, 38)}</div>`
    }).join(''),
  },
  {
    id: 'cycle', name: 'Kredsløb',
    make: (c) => ['Undersøg', 'Byg', 'Test', 'Lær'].map((name, i) => {
      const angle = (i * 90 - 90) * (Math.PI / 180)
      const turn = ((i * 90 - 45) * Math.PI) / 180
      const color = mix(c.accent, c.paper, i * 0.13)
      return `<div style="${box}${at(Math.round(960 + 330 * Math.cos(angle) - 130), Math.round(540 + 330 * Math.sin(angle) - 130), 260, 260)}${middle}border-radius:50%;background:${color};color:${on(color)}">${label(name, 36)}</div>`
        + `<div style="${box}${at(Math.round(960 + 330 * Math.cos(turn) - 40), Math.round(540 + 330 * Math.sin(turn) - 26), 80, 52)}clip-path:polygon(0 38%,56% 38%,56% 0,100% 50%,56% 100%,56% 62%,0 62%);background:${mix(c.ink, c.paper, 0.45)};rotate:${i * 90 + 45}deg"></div>`
    }).join(''),
  },
  {
    id: 'quote', name: 'Citat',
    make: (c) => text('“', `${at(200, 230, 200)}font-size:300px;line-height:1;font-weight:700;color:${c.accent}`)
      + text('Skriv citatet her. Kort er bedst, så publikum kan nå at læse det.', `${at(330, 380, 1300)}font-size:72px;line-height:1.25;font-weight:600`)
      + text('Navn, titel', `${at(330, 720, 1000)}font-size:36px`),
  },
]

export function tableHtml(rows: string[][], header: boolean, { accent, ink, paper }: Colors) {
  const line = mix(ink, paper, 0.78)
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const cell = (tag: string, value: string, css: string) => `<${tag} style="padding:.5em .7em;text-align:left;vertical-align:top;height:1.3em;${css}">${esc(value)}</${tag}>`
  const body = rows.map((row, r) => (header && r === 0
    ? `<tr>${row.map((v) => cell('th', v, `font-weight:600;background:${accent};color:${on(accent)}`)).join('')}</tr>`
    : `<tr>${row.map((v) => cell('td', v, `border-bottom:2px solid ${line}`)).join('')}</tr>`))
  const longest = Math.max(rows.length / 11, 1)
  return `<table style="${box}width:${Math.min(1640, 360 + rows[0].length * 260)}px;border-collapse:collapse;table-layout:fixed;font-size:${Math.round(34 / longest)}px;line-height:1.3">${header ? `<thead>${body[0]}</thead><tbody>${body.slice(1).join('')}</tbody>` : `<tbody>${body.join('')}</tbody>`}</table>`
}
export const emptyTable = (rows: number, columns: number) =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => (r ? '' : `Kolonne ${c + 1}`)))
