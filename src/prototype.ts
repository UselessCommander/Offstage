import { convertFileSrc } from '@tauri-apps/api/core'
import type { Slide } from './deck'

/** Det, Rust skal bruge for at åbne siden. */
export type Page = { url: string; width: number; height: number }
export type Prototype = Page & { image: string }
export type PrototypeStatus = { state: 'opening' | 'live' | 'failed' | 'closed'; index: number; rect: [number, number, number, number] | null }

export const SIZES = [
  { name: 'Computer', width: 1440, height: 900 },
  { name: 'Stor skærm', width: 1920, height: 1080 },
  { name: 'Tablet', width: 820, height: 1180 },
  { name: 'Mobil', width: 390, height: 844 },
]

export const hostOf = (url: string) => {
  try { return new URL(url).host } catch { return '' }
}

/** Gør et indsat link klar. Giver '' for noget, der ikke er et link. */
export function cleanUrl(text: string): string {
  let value = text.trim().match(/<iframe[^>]*\ssrc=["']([^"']+)/i)?.[1]?.replace(/&amp;/g, '&') ?? text.trim()
  if (!value || /\s/.test(value)) return ''
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) value = `${/^(localhost|127\.|192\.168\.|10\.|\[)/.test(value) ? 'http' : 'https'}://${value}`
  let url: URL
  try { url = new URL(value) } catch { return '' }
  if (!/^https?:$/.test(url.protocol) || !(url.hostname.includes('.') || url.hostname === 'localhost' || url.hostname.startsWith('['))) return ''
  // Figmas egen menu skal ikke med på den store skærm.
  if (/(^|\.)figma\.com$/.test(url.hostname) && url.pathname.startsWith('/proto/')) {
    if (!url.searchParams.has('hide-ui')) url.searchParams.set('hide-ui', '1')
    if (!url.searchParams.has('hotspot-hints')) url.searchParams.set('hotspot-hints', '0')
  }
  return url.href
}
/** Et link til selve Figma-filen viser hele editoren. */
export const isFigmaFile = (url: string) => /^https:\/\/([\w-]+\.)*figma\.com\/(design|file|board)\//.test(url)

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export const pictureHtml = (page: Page, image: string) => image
  ? `<img src="${escape(image)}" alt="${escape(hostOf(page.url))}" style="display:block;width:100%;height:100%;object-fit:cover;object-position:top">`
  : `<span style="display:grid;place-items:center;width:100%;height:100%;font:600 28px system-ui,sans-serif;color:#1b211f">${escape(hostOf(page.url))}</span>`

/** Elementet på slidet. Mål er til et slide i 1920. */
export function prototypeHtml(page: Page, image: string) {
  const scale = Math.min(1100 / page.width, 760 / page.height)
  const phone = page.width < 600
  const style = `position:absolute;margin:0;width:${Math.round(page.width * scale)}px;height:${Math.round(page.height * scale)}px;overflow:hidden;background:#e8e8e4;box-sizing:content-box;`
    + (phone ? 'border:12px solid #15181a;border-radius:44px' : 'border:0px solid #15181a;border-radius:12px')
  return `<div data-prototype="${escape(page.url)}" data-size="${page.width}x${page.height}" style="${style}">${pictureHtml(page, image)}</div>`
}

export function prototypesOf(slide: Slide | undefined): Prototype[] {
  if (!slide?.html.includes('data-prototype')) return []
  const document = new DOMParser().parseFromString(slide.html, 'text/html')
  return [...document.querySelectorAll('[data-prototype]')].map((el) => {
    const [width, height] = (el.getAttribute('data-size') ?? '').split('x').map(Number)
    const src = el.querySelector('img')?.getAttribute('src') ?? ''
    return {
      url: el.getAttribute('data-prototype') ?? '',
      width: width || 1440,
      height: height || 900,
      image: src && !/^[a-z]+:/i.test(src) ? `${convertFileSrc('', 'slide')}s/${slide.source}/r/r/r/r/${src}` : src.startsWith('data:image/') ? src : '',
    }
  })
}
export const pageOf = ({ url, width, height }: Page): Page => ({ url, width, height })
