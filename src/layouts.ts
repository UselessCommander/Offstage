import type { Slide } from './deck'

type Box = { kind: 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'image'; text?: string; x: number; y: number; w: number; h?: number; size?: number }
export type SlideLayout = { id: string; name: string; boxes: Box[] }

const lorem = 'Skriv din tekst her'
/** Mål i 1920 × 1080. Farver og skrifttyper kommer fra slidet, det bliver sat efter. */
export const SLIDE_LAYOUTS: SlideLayout[] = [
  { id: 'text', name: 'Overskrift og tekst', boxes: [{ kind: 'h2', text: 'Overskrift', x: 150, y: 120, w: 1620, size: 92 }, { kind: 'p', text: lorem, x: 150, y: 330, w: 1620, size: 46 }] },
  { id: 'title', name: 'Titel', boxes: [{ kind: 'h1', text: 'Titel', x: 150, y: 370, w: 1620, size: 150 }, { kind: 'p', text: 'Undertitel, navn og dato', x: 150, y: 620, w: 1620, size: 46 }] },
  { id: 'chapter', name: 'Kapitel', boxes: [{ kind: 'p', text: 'Del 1', x: 150, y: 390, w: 1620, size: 40 }, { kind: 'h2', text: 'Kapitlets navn', x: 150, y: 460, w: 1620, size: 128 }] },
  { id: 'two', name: 'To spalter', boxes: [
    { kind: 'h2', text: 'Overskrift', x: 150, y: 120, w: 1620, size: 92 },
    { kind: 'h3', text: 'Venstre', x: 150, y: 340, w: 760, size: 52 }, { kind: 'p', text: lorem, x: 150, y: 430, w: 760, size: 40 },
    { kind: 'h3', text: 'Højre', x: 1010, y: 340, w: 760, size: 52 }, { kind: 'p', text: lorem, x: 1010, y: 430, w: 760, size: 40 },
  ] },
  { id: 'three', name: 'Tre punkter', boxes: [
    { kind: 'h2', text: 'Overskrift', x: 150, y: 120, w: 1620, size: 92 },
    ...['Første', 'Andet', 'Tredje'].flatMap((text, i): Box[] => [{ kind: 'h3', text, x: 150 + i * 560, y: 400, w: 500, size: 52 }, { kind: 'p', text: lorem, x: 150 + i * 560, y: 490, w: 500, size: 38 }]),
  ] },
  { id: 'image', name: 'Tekst og billede', boxes: [{ kind: 'h2', text: 'Overskrift', x: 150, y: 330, w: 760, size: 84 }, { kind: 'p', text: lorem, x: 150, y: 560, w: 760, size: 42 }, { kind: 'image', x: 1010, y: 0, w: 910, h: 1080 }] },
  { id: 'picture', name: 'Stort billede', boxes: [{ kind: 'h2', text: 'Overskrift', x: 150, y: 90, w: 1620, size: 72 }, { kind: 'image', x: 150, y: 230, w: 1620, h: 720 }] },
  { id: 'quote', name: 'Citat', boxes: [{ kind: 'quote', text: '“Skriv citatet her”', x: 210, y: 360, w: 1500, size: 84 }, { kind: 'p', text: 'Navn, titel', x: 210, y: 680, w: 1500, size: 40 }] },
  { id: 'heading', name: 'Kun overskrift', boxes: [{ kind: 'h2', text: 'Overskrift', x: 150, y: 120, w: 1620, size: 92 }] },
  { id: 'empty', name: 'Tomt', boxes: [] },
]

/** Den yderste boks og overskriften fra det valgte slide går igen, så det nye ligner resten. */
export function layoutHtml(layout: SlideLayout, like: Slide | undefined): string {
  const scale = (like?.width ?? 1920) / 1920
  const px = (n: number) => `${Math.round(n * scale)}px`
  const page = new DOMParser().parseFromString(like?.html ?? '', 'text/html').body
  const only = page.children.length === 1 && /^(SECTION|DIV|ARTICLE|MAIN)$/.test(page.children[0].tagName) ? page.children[0] : null
  const root = (only?.cloneNode(false) as HTMLElement | undefined) ?? document.createElement('section')
  for (const { name } of [...root.attributes]) if (/^(data-(?!sf)|id$)/.test(name)) root.removeAttribute(name)
  const heading = page.querySelector('h1, h2')
  layout.boxes.forEach((b) => {
    const el = document.createElement(b.kind === 'image' ? 'div' : b.kind === 'quote' ? 'p' : b.kind)
    if (heading && heading.className && (b.kind === 'h1' || b.kind === 'h2') && heading.tagName.toLowerCase() === b.kind) el.className = heading.className
    if (b.kind === 'image') el.setAttribute('data-placeholder', 'image')
    else el.textContent = b.text ?? ''
    el.setAttribute('style', `position:absolute;margin:0;left:${px(b.x)};top:${px(b.y)};width:${px(b.w)};${b.h ? `height:${px(b.h)}` : `font-size:${px(b.size ?? 40)};line-height:${b.kind === 'p' ? 1.45 : 1.1};text-align:left`}`)
    root.append('\n  ', el)
  })
  if (layout.boxes.length) root.append('\n')
  return root.outerHTML
}
