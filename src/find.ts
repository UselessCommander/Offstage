import type { Deck } from './deck'

export type Hit = { slide: string; index: number; where: 'slide' | 'notes'; before: string; match: string; after: string }

const pattern = (query: string, exact: boolean) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), exact ? 'g' : 'gi')
function* textNodes(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    // Diagrammer tegnes ud fra deres data og skal rettes dér.
    if (!node.parentElement?.closest('script, style, [data-chart]')) yield node
  }
}
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html').body

export function find(deck: Deck, query: string, exact: boolean): Hit[] {
  if (!query.trim()) return []
  const re = pattern(query, exact)
  const hits: Hit[] = []
  const add = (text: string, slide: string, index: number, where: Hit['where']) => {
    for (const m of text.matchAll(re)) {
      hits.push({ slide, index, where, match: m[0], before: text.slice(Math.max(0, m.index - 24), m.index).trimStart(), after: text.slice(m.index + m[0].length, m.index + m[0].length + 32) })
    }
  }
  deck.slides.forEach((s, index) => {
    for (const node of textNodes(parse(s.html))) add(node.data, s.id, index, 'slide')
    add(s.notes, s.id, index, 'notes')
  })
  return hits
}

export function replaceAll(deck: Deck, query: string, to: string, exact: boolean): Deck {
  const re = pattern(query, exact)
  // "Klik" bliver til "Trin", selv om der er søgt med småt.
  const like = (found: string) => (!exact && /^\p{Lu}/u.test(found) && !/^\p{Lu}/u.test(query) ? to.charAt(0).toUpperCase() + to.slice(1) : to)
  const swap = (text: string) => text.replace(re, like)
  return {
    ...deck,
    slides: deck.slides.map((s) => {
      const body = parse(s.html)
      let touched = false
      for (const node of textNodes(body)) {
        const next = swap(node.data)
        if (next !== node.data) {
          node.data = next
          touched = true
        }
      }
      return { ...s, html: touched ? body.innerHTML : s.html, notes: swap(s.notes) }
    }),
  }
}
