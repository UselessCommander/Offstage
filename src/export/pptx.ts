import { strToU8, zipSync } from 'fflate'
import type { TextBox } from '../camera'

export type PptxSlide = { jpeg: Uint8Array; width: number; boxes: TextBox[]; notes: string; hidden: boolean; transition?: string }

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CT = 'application/vnd.openxmlformats-officedocument.presentationml'
const W = 12192000
const H = 6858000
// eslint-disable-next-line no-control-regex
const esc = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const rels = (list: [string, string, string, boolean?][]) =>
  `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const COLORMAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
const color = (name: string, value: string) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`
const theme = (name: string) => `${X}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements><a:clrScheme name="${name}">${color('dk1', '000000')}${color('lt1', 'FFFFFF')}${color('dk2', '1B211F')}${color('lt2', 'F3F3F0')}${color('accent1', '1F5C4A')}${color('accent2', 'E8A33D')}${color('accent3', '2F74C0')}${color('accent4', '8E4EC6')}${color('accent5', 'B4532A')}${color('accent6', '626A66')}${color('hlink', '0B63B5')}${color('folHlink', '7B2D8B')}</a:clrScheme><a:fontScheme name="${name}"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="${name}"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`

/** Teksten som rigtige tekstfelter. Målene er CSS-pixels på et slide med bredden `width`. */
function shape(box: TextBox, id: number, width: number, link: (url: string) => string) {
  const emu = (n: number) => Math.round((n * W) / width)
  const points = (n: number) => Math.round((n * 96000) / width)
  const name = box.runs.map((r) => r.text).join('').trim().slice(0, 40)
  // Lidt ekstra plads, for bogstaverne er sjældent præcis lige så brede i PowerPoint.
  const room = box.single ? 0 : box.w * 0.02
  const x = box.align === 'right' ? box.x - room : box.align === 'center' ? box.x - room / 2 : box.x
  const paragraphs: TextBox['runs'][] = [[]]
  for (const run of box.runs) {
    if (run.break) paragraphs.push([])
    else if (run.text) paragraphs.at(-1)!.push(run)
  }
  const align = { left: 'l', center: 'ctr', right: 'r', justify: 'just' }[box.align] ?? 'l'
  const props = `<a:pPr algn="${align}"><a:lnSpc><a:spcPts val="${Math.max(100, points(box.line))}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/></a:pPr>`
  const run = (r: TextBox['runs'][number]) => {
    const font = `<a:latin typeface="${esc(r.font)}"/><a:cs typeface="${esc(r.font)}"/>`
    const fill = `<a:solidFill><a:srgbClr val="${r.color.slice(1).toUpperCase()}">${r.alpha < 0.99 ? `<a:alpha val="${Math.round(r.alpha * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`
    return `<a:r><a:rPr lang="da-DK" sz="${Math.min(400000, Math.max(100, points(r.size)))}"${r.bold ? ' b="1"' : ' b="0"'}${r.italic ? ' i="1"' : ''}${r.underline ? ' u="sng"' : ''}${r.spacing ? ` spc="${points(r.spacing)}"` : ''} dirty="0">${fill}${font}${r.href ? `<a:hlinkClick r:id="${link(r.href)}"/>` : ''}</a:rPr><a:t>${esc(r.text)}</a:t></a:r>`
  }
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name) || `Tekst ${id}`}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${box.angle ? ` rot="${Math.round((((box.angle % 360) + 360) % 360) * 60000)}"` : ''}><a:off x="${emu(x)}" y="${emu(box.y)}"/><a:ext cx="${Math.max(1, emu(box.w + room))}" cy="${Math.max(1, emu(box.h))}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="${box.single ? 'none' : 'square'}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs.map((p) => `<a:p>${props}${p.map(run).join('')}</a:p>`).join('')}</p:txBody></p:sp>`
}

const notesBody = (notes: string) => notes.split('\n').map((line) => `<a:p>${line ? `<a:r><a:rPr lang="da-DK"/><a:t>${esc(line)}</a:t></a:r>` : ''}</a:p>`).join('')
const place = (x: number, y: number, w: number, h: number) => `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`

/** Hvert slide er et billede som baggrund og teksten ovenpå, så den kan rettes i PowerPoint. */
export function makePptx(title: string, slides: PptxSlide[]): Uint8Array {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {}
  const add = (path: string, xml: string) => { files[path] = strToU8(xml) }
  const withNotes = slides.some((s) => s.notes.trim())
  const has = (s: PptxSlide) => !!s.notes.trim()

  add('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${CT}.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${withNotes ? `<Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="${CT}.notesMaster+xml"/>` : ''}${slides.map((s, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${CT}.slide+xml"/>${has(s) ? `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="${CT}.notesSlide+xml"/>` : ''}`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`)
  add('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId3', 'extended-properties', 'docProps/app.xml']]).replace('</Relationships>', '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'))
  const now = new Date().toISOString().replace(/\.\d+Z/, 'Z')
  add('docProps/core.xml', `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`)
  add('docProps/app.xml', `${X}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Offstage</Application></Properties>`)
  add('ppt/presentation.xml', `${X}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${withNotes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/></p:presentation>`)
  add('ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...(withNotes ? [['rId2', 'notesMaster', 'notesMasters/notesMaster1.xml'] as [string, string, string]] : []), ['rId3', 'theme', 'theme/theme1.xml'], ...slides.map((_, i): [string, string, string] => [`rId${10 + i}`, 'slide', `slides/slide${i + 1}.xml`])]))
  add('ppt/theme/theme1.xml', theme('Offstage'))
  add('ppt/slideMasters/slideMaster1.xml', `${X}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld>${COLORMAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`)
  add('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]))
  add('ppt/slideLayouts/slideLayout1.xml', `${X}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Tomt"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`)
  add('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]))
  if (withNotes) {
    add('ppt/theme/theme2.xml', theme('Noter'))
    add('ppt/notesMasters/notesMaster1.xml', `${X}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>${place(685800, 1143000, 5486400, 3086100)}</p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Noter"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr>${place(685800, 4400550, 5486400, 3600450)}<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld>${COLORMAP}<p:notesStyle/></p:notesMaster>`)
    add('ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([['rId1', 'theme', '../theme/theme2.xml']]))
  }
  slides.forEach((s, i) => {
    const n = i + 1
    const list: [string, string, string, boolean?][] = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'image', `../media/slide${n}.jpg`]]
    if (has(s)) list.push(['rId3', 'notesSlide', `../notesSlides/notesSlide${n}.xml`])
    const link = (url: string) => {
      const known = list.find((l) => l[2] === url && l[3])
      if (known) return known[0]
      list.push([`rId${list.length + 10}`, 'hyperlink', url, true])
      return list.at(-1)![0]
    }
    const shapes = s.boxes.map((box, k) => shape(box, k + 2, s.width, link)).join('')
    const change = s.transition === 'push' ? '<p:transition><p:push dir="l"/></p:transition>' : s.transition ? '<p:transition><p:fade/></p:transition>' : ''
    add(`ppt/slides/slide${n}.xml`, `${X}<p:sld ${NS}${s.hidden ? ' show="0"' : ''}><p:cSld><p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId2"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${change}</p:sld>`)
    add(`ppt/slides/_rels/slide${n}.xml.rels`, rels(list))
    files[`ppt/media/slide${n}.jpg`] = [s.jpeg, { level: 0 }]
    if (has(s)) {
      add(`ppt/notesSlides/notesSlide${n}.xml`, `${X}<p:notes ${NS}><p:cSld><p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Noter"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${notesBody(s.notes)}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`)
      add(`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${n}.xml`]]))
    }
  })
  return zipSync(files, { level: 6 })
}
