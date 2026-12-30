import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { useEffect, useRef, useState } from 'react'
import { withCamera } from '../camera'
import { type Deck, slideUrl } from '../deck'
import { Icon, type IconName } from '../ui/Icon'
import { Dialog } from '../Dialog'
import { makePptx, type PptxSlide } from './pptx'
import { makeNotesPdf, makePdf, type NotesPage, type PdfPage } from './pdf'

type Props = { deck: Deck; index: number; sync: () => Promise<unknown>; onClose: () => void; onDone: (message: string) => void }

const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Præsentation'

/** Tegner billedet i den opløsning, det er taget i, dog højst 4K. */
async function convert(picture: string, type: 'image/png' | 'image/jpeg', most = 3840) {
  if (!picture.startsWith('data:')) throw `Der kunne ikke tages et billede af slidet: ${picture}`
  const image = new Image()
  image.src = picture
  await image.decode()
  const width = Math.min(most, image.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round((width * 9) / 16)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92))
  if (!blob) throw 'Billedet kunne ikke gemmes.'
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}

const write = async (path: string, bytes: Uint8Array) =>
  invoke('export_write', bytes, { headers: { 'x-path': encodeURIComponent(path) } })

const measurer = () => {
  const context = document.createElement('canvas').getContext('2d')!
  context.font = '100px Helvetica, Arial, sans-serif'
  return (text: string) => context.measureText(text).width / 100
}

export function ExportDialog({ deck, index, sync, onClose, onDone }: Props) {
  const [format, setFormat] = useState<'pdf' | 'notes' | 'pptx' | 'png'>('pdf')
  const [range, setRange] = useState<'all' | 'one'>('all')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const stopped = useRef(false)
  useEffect(() => {
    stopped.current = false
    return () => { stopped.current = true }
  }, [])

  // Skjulte slides kommer kun med til PowerPoint, som også kan skjule dem.
  const slides = range === 'one' ? [deck.slides[index]] : format === 'pptx' ? deck.slides : deck.slides.filter((s) => !s.hidden)
  const name = safe(deck.title)

  async function run() {
    setError('')
    const type = format === 'notes' ? 'pdf' : format
    const many = format === 'png' && slides.length > 1
    const chosen = many
      ? await open({ directory: true, title: 'Vælg, hvor mappen med billeder skal ligge' })
      : await save({ defaultPath: `${name}${range === 'one' ? ` slide ${index + 1}` : ''}${format === 'notes' ? ' med noter' : ''}.${type}`, filters: [{ name: format === 'pptx' ? 'PowerPoint' : type.toUpperCase(), extensions: [type] }] })
    if (!chosen) return
    setProgress(0)
    try {
      await sync()
      const pages: PdfPage[] = []
      const sheets: NotesPage[] = []
      const files: Uint8Array[] = []
      const pptx: PptxSlide[] = []
      await withCamera(true, async (shoot) => {
        for (const [i, slide] of slides.entries()) {
          if (stopped.current) return
          setProgress(i)
          const { picture, layout, boxes } = await shoot(slideUrl(deck, slide), format === 'pptx')
          if (format === 'pdf') {
            const { bytes, width, height } = await convert(picture, 'image/jpeg')
            pages.push({ id: slide.id, jpeg: bytes, width, height, slideWidth: slide.width ?? 1920, layout })
          } else if (format === 'notes') {
            const { bytes, width, height } = await convert(picture, 'image/jpeg', 1600)
            sheets.push({ jpeg: bytes, width, height, notes: slide.notes, number: deck.slides.indexOf(slide) + 1 })
          } else if (format === 'pptx') {
            const { bytes } = await convert(picture, 'image/jpeg')
            pptx.push({ jpeg: bytes, width: slide.width ?? 1920, boxes, notes: slide.notes, hidden: !!slide.hidden, transition: slide.transition })
          } else files.push((await convert(picture, 'image/png')).bytes)
        }
      })
      if (stopped.current) return
      if (format === 'pdf') {
        await write(chosen, new Uint8Array(await makePdf(deck.title, pages, measurer()).arrayBuffer()))
        onDone('PDF\'en er gemt.')
      } else if (format === 'notes') {
        await write(chosen, new Uint8Array(await makeNotesPdf(deck.title, sheets, measurer()).arrayBuffer()))
        onDone('PDF\'en med noter er gemt.')
      } else if (format === 'pptx') {
        await write(chosen, makePptx(deck.title, pptx))
        onDone('PowerPoint-filen er gemt.')
      } else if (many) {
        const folder = await invoke<string>('export_folder', { parent: chosen, name: `${name} billeder` })
        const digits = String(files.length).length
        for (const [i, bytes] of files.entries()) await write(`${folder}/${name} ${String(i + 1).padStart(Math.max(2, digits), '0')}.png`, bytes)
        onDone(`${files.length} billeder er gemt i mappen "${folder.split(/[\\/]/).pop()}".`)
      } else {
        await write(chosen, files[0])
        onDone('Billedet er gemt.')
      }
    } catch (e) {
      setError(String(e))
      setProgress(null)
    }
  }

  const pick = <T extends string>(group: string, value: T, current: T, set: (v: T) => void, title: string, text: string, icon: IconName) => (
    <label className={value === current ? 'on' : ''}>
      <input type="radio" name={group} checked={value === current} onChange={() => set(value)} />
      <Icon name={icon} size={22} />
      <span><strong>{title}</strong><br />{text}</span>
    </label>
  )

  if (progress !== null) {
    return (
      <Dialog title="Eksporterer …" onClose={onClose}>
        <progress max={slides.length} value={progress} />
        <p className="muted">Slide {progress + 1} af {slides.length}. Det tager et par sekunder pr. slide.</p>
        <div className="row"><button onClick={onClose}>Annullér</button></div>
      </Dialog>
    )
  }
  return (
    <Dialog title="Eksportér" onClose={onClose}>
      <div className="choices">
        {pick('format', 'pdf', format, setFormat, 'PDF', 'Én side pr. slide. Man kan søge i teksten og klikke på links.', 'pdf')}
        {pick('format', 'notes', format, setFormat, 'PDF med noter', 'A4-ark til print med slidet øverst og dine noter under.', 'notes')}
        {pick('format', 'pptx', format, setFormat, 'PowerPoint', 'Teksten og noterne kan rettes. Former, billeder og diagrammer bliver til ét billede bagved.', 'pptx')}
        {pick('format', 'png', format, setFormat, 'PNG-billeder', 'Ét billede pr. slide.', 'picture')}
      </div>
      <div className="choices">
        {pick('range', 'all', range, setRange, 'Hele præsentationen', `${range === 'all' ? slides.length : deck.slides.length} slides${range === 'all' && slides.length < deck.slides.length ? ', uden de skjulte' : ''}`, 'slides')}
        {pick('range', 'one', range, setRange, 'Kun det valgte slide', `Slide ${index + 1}`, 'slide')}
      </div>
      <p className="muted">Animationer vises, som de ser ud til sidst. Video bliver til et stillbillede, og af sider, der kan scrolles, kommer kun toppen med.</p>
      {format === 'pptx' && <p className="muted">Skrifttyper følger ikke med i filen. Mangler de på den anden computer, vælger PowerPoint en anden. Klik, der viser én ting ad gangen, kommer heller ikke med.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="row"><button className="primary" disabled={!slides.length} onClick={run}><Icon name="download" />Eksportér</button></div>
    </Dialog>
  )
}
