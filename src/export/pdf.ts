import type { Layout } from '../camera'

/** `id` er slidets, så et link kan føre til dets side. */
export type PdfPage = { id: string; jpeg: Uint8Array; width: number; height: number; slideWidth: number; layout: Layout }

/** Tegn uden for Latin-1, som PDF'ens standardskrift kan. */
const EXTRA: Record<string, number> = {
  '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142,
  '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159,
}
const encode = (text: string) => [...text].flatMap((c) => {
  const code = EXTRA[c] ?? c.codePointAt(0)!
  return code >= 32 && code < 256 ? [code] : []
})
const hex = (codes: number[]) => codes.map((c) => c.toString(16).padStart(2, '0')).join('')
const n = (value: number) => (Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '0')

/** Hvert slide er et billede med usynlig tekst ovenpå, så man kan søge, kopiere og klikke på links. */
export function makePdf(title: string, pages: PdfPage[], measure: (text: string) => number): Blob {
  const W = 960
  const H = 540
  const chunks: (string | Uint8Array)[] = []
  const offsets: number[] = []
  let length = 0
  const write = (part: string | Uint8Array) => {
    chunks.push(part)
    length += part.length
  }
  const object = (id: number, dictionary: string, stream?: string | Uint8Array) => {
    offsets[id] = length
    write(`${id} 0 obj\n${stream ? `<<${dictionary}/Length ${stream.length}>>\nstream\n` : dictionary}`)
    if (stream) {
      write(stream)
      write('\nendstream')
    }
    write('\nendobj\n')
  }

  write('%PDF-1.7\n')
  const first = 5
  object(1, `<</Type/Catalog/Pages 2 0 R/Lang(da)/ViewerPreferences<</DisplayDocTitle true>>>>`)
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}]>>`)
  object(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>')
  object(4, `<</Title<feff${[...Array(title.length).keys()].map((i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>/Producer(Offstage)>>`)
  pages.forEach((page, i) => {
    const id = first + i * 3
    const k = W / page.slideWidth
    const lines = page.layout.texts.flatMap(({ text, x, y, w, size }) => {
      const codes = encode(text)
      const natural = measure(text) * size
      if (!codes.length || !(natural > 0) || !(size > 0)) return []
      return [`${n(size * k)} 0 0 ${n(size * k)} ${n(x * k)} ${n(H - y * k)} Tm ${n((w / natural) * 100)} Tz /F 1 Tf <${hex(codes)}> Tj`]
    })
    const links = page.layout.links.flatMap(({ url, x, y, w, h }) => /^(https?|mailto):[\x21-\x7e]+$/.test(url)
      ? [`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${n(x * k)} ${n(H - (y + h) * k)} ${n((x + w) * k)} ${n(H - y * k)}]/A<</S/URI/URI(${url.replace(/[\\()]/g, '\\$&')})>>>>`]
      : [])
    for (const { url, x, y, w, h } of page.layout.links) {
      const to = url.startsWith('#slide-') ? pages.findIndex((p) => p.id === url.slice(7)) : -1
      if (to >= 0) links.push(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${n(x * k)} ${n(H - (y + h) * k)} ${n((x + w) * k)} ${n(H - y * k)}]/Dest[${first + to * 3} 0 R/Fit]>>`)
    }
    object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${id + 1} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</I ${id + 2} 0 R>>>>${links.length ? `/Annots[${links.join('')}]` : ''}>>`)
    object(id + 1, '', `q ${W} 0 0 ${H} 0 0 cm /I Do Q\nBT 3 Tr\n${lines.join('\n')}\nET`)
    object(id + 2, `/Type/XObject/Subtype/Image/Width ${page.width}/Height ${page.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, page.jpeg)
  })
  const start = length
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  write(`trailer\n<</Size ${offsets.length}/Root 1 0 R/Info 4 0 R>>\nstartxref\n${start}\n%%EOF\n`)
  // Alt undtagen billederne er ASCII, så tegn og bytes er det samme.
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
}
