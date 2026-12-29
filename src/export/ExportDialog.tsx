import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { useEffect, useRef, useState } from 'react'
import { withCamera } from '../camera'
import { type Deck, slideUrl } from '../deck'
import { Dialog } from '../Dialog'
import { makePdf, type PdfPage } from './pdf'

type Props = { deck: Deck; index: number; sync: () => Promise<unknown>; onClose: () => void; onDone: (message: string) => void }

const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Præsentation'

/** Tegner billedet i den opløsning, det er taget i, dog højst 4K. */
async function convert(picture: string, type: 'image/png' | 'image/jpeg') {
  if (!picture.startsWith('data:')) throw `Der kunne ikke tages et billede af slidet: ${picture}`
  const image = new Image()
  image.src = picture
  await image.decode()
  const width = Math.min(3840, image.naturalWidth)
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
  const [format, setFormat] = useState<'pdf' | 'png'>('pdf')
  const [range, setRange] = useState<'all' | 'one'>('all')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const stopped = useRef(false)
  useEffect(() => {
    stopped.current = false
    return () => { stopped.current = true }
  }, [])

  const slides = range === 'all' ? deck.slides : [deck.slides[index]]
  const name = safe(deck.title)

  async function run() {
    setError('')
    const many = format === 'png' && slides.length > 1
    const chosen = many
      ? await open({ directory: true, title: 'Vælg, hvor mappen med billeder skal ligge' })
      : await save({ defaultPath: `${name}${range === 'one' ? ` slide ${index + 1}` : ''}.${format}`, filters: [{ name: format.toUpperCase(), extensions: [format] }] })
    if (!chosen) return
    setProgress(0)
    try {
      await sync()
      const pages: PdfPage[] = []
      const files: Uint8Array[] = []
      await withCamera(true, async (shoot) => {
        for (const [i, slide] of slides.entries()) {
          if (stopped.current) return
          setProgress(i)
          const { picture, layout } = await shoot(slideUrl(deck, slide))
          if (format === 'pdf') {
            const { bytes, width, height } = await convert(picture, 'image/jpeg')
            pages.push({ jpeg: bytes, width, height, slideWidth: slide.width ?? 1920, layout })
          } else files.push((await convert(picture, 'image/png')).bytes)
        }
      })
      if (stopped.current) return
      if (format === 'pdf') {
        await write(chosen, new Uint8Array(await makePdf(deck.title, pages, measurer()).arrayBuffer()))
        onDone('PDF\'en er gemt.')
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

  const pick = <T extends string>(group: string, value: T, current: T, set: (v: T) => void, title: string, text: string) => (
    <label className={value === current ? 'on' : ''}>
      <input type="radio" name={group} checked={value === current} onChange={() => set(value)} />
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
        {pick('format', 'pdf', format, setFormat, 'PDF', 'Én side pr. slide. Man kan søge i teksten og klikke på links.')}
        {pick('format', 'png', format, setFormat, 'PNG-billeder', 'Ét billede pr. slide.')}
      </div>
      <div className="choices">
        {pick('range', 'all', range, setRange, 'Hele præsentationen', `${deck.slides.length} slides`)}
        {pick('range', 'one', range, setRange, 'Kun det valgte slide', `Slide ${index + 1}`)}
      </div>
      <p className="muted">Animationer vises, som de ser ud til sidst. Video bliver til et stillbillede, og af sider, der kan scrolles, kommer kun toppen med.</p>
      {error && <p role="alert">{error}</p>}
      <div className="row"><button className="primary" onClick={run}>Eksportér</button></div>
    </Dialog>
  )
}
