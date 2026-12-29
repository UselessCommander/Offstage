import * as Y from 'yjs'
import { align, textChange } from '../../src-tauri/src/align.js'

/** HTML som træ. `style` er delt op, så to personer kan ændre hver sin egenskab på samme element. */
type Node =
  | { type: 'text'; text: string }
  | { type: 'comment'; text: string }
  | { type: 'element'; tag: string; attrs: Map<string, string>; kids: Node[] }

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
const RAW = new Set('script style xmp iframe noembed noframes'.split(' '))
const STYLE = 'style:'

/** Deler på semikolon, men ikke inde i url(...) eller tekst. */
export function declarations(style: string) {
  const parts: string[] = []
  let [depth, quote, from] = [0, '', 0]
  for (let i = 0; i < style.length; i++) {
    const c = style[i]
    if (c === '\\') i++
    else if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ';' && depth <= 0) {
      parts.push(style.slice(from, i))
      from = i + 1
    }
  }
  parts.push(style.slice(from))
  const out = new Map<string, string>()
  for (const part of parts) {
    const colon = part.indexOf(':')
    const name = part.slice(0, colon).trim()
    if (colon > 0 && name) out.set(name.startsWith('--') ? name : name.toLowerCase(), part.slice(colon + 1).trim())
  }
  return out
}

/** Fast rækkefølge hos alle. Samlede egenskaber (background) skal stå før de enkelte (background-clip). */
function styleRank(name: string) {
  if (name.startsWith('--') || name === 'inset' || name === 'gap' || name === 'all') return 0
  return name.startsWith('-') ? 2 : 1
}
const byStyle = (a: string, b: string) => styleRank(a) - styleRank(b) || (a < b ? -1 : a > b ? 1 : 0)

function fromDom(node: ChildNode): Node | null {
  if (node.nodeType === 3) return { type: 'text', text: (node as Text).data }
  if (node.nodeType === 8) return { type: 'comment', text: (node as Comment).data }
  if (node.nodeType !== 1) return null
  const element = node as Element
  const attrs = new Map<string, string>()
  for (const { name, value } of element.attributes) {
    if (name === 'style') for (const [property, v] of declarations(value)) attrs.set(STYLE + property, v)
    else attrs.set(name, value)
  }
  const inner = element instanceof HTMLTemplateElement ? element.content : element
  return { type: 'element', tag: element.namespaceURI === 'http://www.w3.org/1999/xhtml' ? element.localName : element.tagName, attrs, kids: children(inner) }
}
const children = (parent: globalThis.Node) => [...parent.childNodes].map(fromDom).filter((n) => n !== null)

let inert: Document | undefined
export function parse(html: string): Node[] {
  // Et dokument uden vindue: ingen scripts kører, og intet hentes.
  inert ??= document.implementation.createHTMLDocument('')
  const template = inert.createElement('template')
  template.innerHTML = html
  return children(template.content)
}

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttribute = (text: string) => text.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;')

function renderNode(node: Node, raw = false): string {
  if (node.type === 'text') return raw ? node.text : escapeText(node.text)
  if (node.type === 'comment') return `<!--${node.text}-->`
  const names = [...node.attrs.keys()]
  const plain = names.filter((n) => !n.startsWith(STYLE)).sort()
  const style = names.filter((n) => n.startsWith(STYLE)).map((n) => n.slice(STYLE.length)).sort(byStyle)
  const attrs = plain.map((n) => ` ${n}="${escapeAttribute(node.attrs.get(n)!)}"`)
  if (style.length) attrs.push(` style="${escapeAttribute(style.map((n) => `${n}: ${node.attrs.get(STYLE + n)};`).join(' '))}"`)
  const open = `<${node.tag}${attrs.join('')}>`
  return VOID.has(node.tag) ? open : `${open}${node.kids.map((k) => renderNode(k, RAW.has(node.tag))).join('')}</${node.tag}>`
}

const COMMENT = '#comment'

function fromShared(item: unknown): Node | null {
  if (item instanceof Y.XmlText) return { type: 'text', text: item.toString() }
  if (!(item instanceof Y.XmlElement)) return null
  const attrs = item.getAttributes() as Record<string, string>
  if (item.nodeName === COMMENT) return { type: 'comment', text: attrs.text ?? '' }
  return { type: 'element', tag: item.nodeName, attrs: new Map(Object.entries(attrs)), kids: sharedChildren(item) }
}
const sharedChildren = (parent: Y.XmlFragment) => parent.toArray().map(fromShared).filter((n) => n !== null)

export const render = (fragment: Y.XmlFragment) => sharedChildren(fragment).map((n) => renderNode(n)).join('')

function build(node: Node): Y.XmlElement | Y.XmlText {
  if (node.type === 'text') return new Y.XmlText(node.text)
  if (node.type === 'comment') {
    const comment = new Y.XmlElement(COMMENT)
    comment.setAttribute('text', node.text)
    return comment
  }
  const element = new Y.XmlElement(node.tag)
  for (const [name, value] of node.attrs) element.setAttribute(name, value)
  element.insert(0, node.kids.map(build))
  return element
}

export function patchText(shared: Y.Text, text: string) {
  const { at, remove, insert } = textChange(shared.toString(), text)
  if (remove) shared.delete(at, remove)
  if (insert) shared.insert(at, insert)
}

/** Ændrer kun det, der er anderledes, så andres samtidige ændringer overlever. */
export function patch(parent: Y.XmlFragment, next: Node[]) {
  const items = parent.toArray()
  const old = items.map((item) => fromShared(item)!)
  const pairs = align(old.map((n) => renderNode(n)), next.map((n) => renderNode(n)), (i, j) => {
    const [a, b] = [old[i], next[j]]
    return a.type === b.type && (a.type !== 'element' || a.tag === (b as typeof a).tag)
  })
  let at = 0
  for (const [i, j] of pairs) {
    if (j < 0) {
      parent.delete(at, 1)
      continue
    }
    const node = next[j]
    if (i < 0) parent.insert(at, [build(node)])
    else if (renderNode(old[i]) !== renderNode(node)) {
      const item = items[i]
      if (node.type === 'text') patchText(item as Y.XmlText, node.text)
      else if (node.type === 'comment') (item as Y.XmlElement).setAttribute('text', node.text)
      else {
        const element = item as Y.XmlElement
        const before = (old[i] as typeof node).attrs
        for (const name of before.keys()) if (!node.attrs.has(name)) element.removeAttribute(name)
        for (const [name, value] of node.attrs) if (before.get(name) !== value) element.setAttribute(name, value)
        patch(element, node.kids)
      }
    }
    at++
  }
}
