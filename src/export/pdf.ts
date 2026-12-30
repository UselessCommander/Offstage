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

/** Det fælles for en PDF: nummererede dele, som til sidst får en oversigt over, hvor de står. */
function writer() {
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
  const finish = () => {
    const start = length
    write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
    write(`trailer\n<</Size ${offsets.length}/Root 1 0 R/Info 4 0 R>>\nstartxref\n${start}\n%%EOF\n`)
    // Alt undtagen billederne er ASCII, så tegn og bytes er det samme.
    return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
  }
  return { object, finish }
}
const information = (title: string) => `<</Title<feff${[...Array(title.length).keys()].map((i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>/Producer(Offstage)>>`
const CATALOG = '<</Type/Catalog/Pages 2 0 R/Lang(da)/ViewerPreferences<</DisplayDocTitle true>>>>'
const HELVETICA = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'

/** Deler en note op i linjer, der kan være på siden. Tomme linjer bliver stående. */
export function wrapNotes(notes: string, room: number, measure: (text: string) => number): string[] {
  return notes.replace(/\r/g, '').split('\n').flatMap((paragraph) => {
    const lines: string[] = []
    let line = ''
    for (let word of paragraph.trim().split(/\s+/)) {
      if (line && measure(`${line} ${word}`) > room) {
        lines.push(line)
        line = ''
      }
      // Et meget langt ord, fx en adresse, må deles.
      while (!line && measure(word) > room) {
        let fits = 1
        while (fits < word.length && measure(word.slice(0, fits + 1)) <= room) fits++
        lines.push(word.slice(0, fits))
        word = word.slice(fits)
      }
      line = line ? `${line} ${word}` : word
    }
    return [...lines, line]
  })
}

export type NotesPage = { jpeg: Uint8Array; width: number; height: number; notes: string; number: number }
/** Et A4-ark pr. slide med slidet øverst og noterne under. Er noterne lange, fortsætter de på næste ark. */
export function makeNotesPdf(title: string, pages: NotesPage[], measure: (text: string) => number): Blob {
  const [W, H, side, size, leading] = [595, 842, 50, 11.5, 17]
  const wide = W - side * 2
  const { object, finish } = writer()
  const text = (words: string, x: number, y: number, points = size) => `BT /F ${n(points)} Tf ${n(x)} ${n(y)} Td <${hex(encode(words))}> Tj ET`
  const sheets = pages.flatMap((page, i) => {
    const lines = wrapNotes(page.notes.trim(), wide / size, measure)
    const tall = (wide * page.height) / page.width
    const first = Math.floor((H - 44 - tall - 40 - 64) / leading)
    const rest = Math.floor((H - 70 - 64) / leading)
    const parts = [lines.slice(0, first)]
    for (let at = first; at < lines.length; at += rest) parts.push(lines.slice(at, at + rest))
    return parts.map((part, j) => ({ page, image: i, part, first: !j, tall }))
  })
  const images = 5
  const start = images + pages.length
  object(1, CATALOG)
  object(2, `<</Type/Pages/Count ${sheets.length}/Kids[${sheets.map((_, i) => `${start + i * 2} 0 R`).join(' ')}]>>`)
  object(3, HELVETICA)
  object(4, information(title))
  pages.forEach((page, i) => object(images + i, `/Type/XObject/Subtype/Image/Width ${page.width}/Height ${page.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, page.jpeg))
  sheets.forEach(({ page, image, part, first, tall }, i) => {
    const top = first ? H - 44 - tall : H - 44
    const drawn = [
      ...(first ? [`q ${n(wide)} 0 0 ${n(tall)} ${side} ${n(top)} cm /I Do Q`, `q 0.8 G 0.5 w ${side} ${n(top)} ${n(wide)} ${n(tall)} re S Q`] : []),
      ...(part.some((l) => l) ? part.flatMap((l, j) => (l ? [text(l, side, top - 34 - j * leading)] : [])) : first ? [`0.55 g`, text('Ingen noter', side, top - 34), '0 g'] : []),
      '0.45 g',
      text(title.length > 70 ? `${title.slice(0, 69)}…` : title, side, 34, 9),
      text(`Slide ${page.number}${first ? '' : ', fortsat'}`, W - side - measure(`Slide ${page.number}${first ? '' : ', fortsat'}`) * 9, 34, 9),
    ]
    object(start + i * 2, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${start + i * 2 + 1} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</I ${images + image} 0 R>>>>>>`)
    object(start + i * 2 + 1, '', drawn.join('\n'))
  })
  return finish()
}

/** Hvert slide er et billede med usynlig tekst ovenpå, så man kan søge, kopiere og klikke på links. */
export function makePdf(title: string, pages: PdfPage[], measure: (text: string) => number): Blob {
  const W = 960
  const H = 540
  const { object, finish } = writer()
  const first = 5
  object(1, CATALOG)
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}]>>`)
  object(3, HELVETICA)
  object(4, information(title))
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
  return finish()
}
