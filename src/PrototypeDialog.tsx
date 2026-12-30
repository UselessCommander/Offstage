import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { Icon } from './ui/Icon'
import { Dialog } from './Dialog'
import { cleanUrl, isFigmaFile, type Page, SIZES } from './prototype'

type Props = {
  source: string
  /** Prototypen, der rettes, ellers null. */
  current: Page | null
  onClose: () => void
  onDone: (page: Page, image: string, message: string) => void
}

export function PrototypeDialog({ source, current, onClose, onDone }: Props) {
  const [link, setLink] = useState(current?.url ?? '')
  const [size, setSize] = useState({ width: current?.width ?? 1440, height: current?.height ?? 900 })
  const preset = SIZES.findIndex((s) => s.width === size.width && s.height === size.height)
  const [custom, setCustom] = useState(preset < 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = cleanUrl(link)
  const valid = !!url && [size.width, size.height].every((n) => n >= 200 && n <= 4000)
  const page = { url, ...size }

  async function finish() {
    setBusy(true)
    setError('')
    try {
      onDone(page, await invoke<string>('prototype_shoot', { page, source }), '')
    } catch (e) {
      onDone(page, '', `Prototypen er sat ind, men uden billede. ${e} Vælg den, og tryk "Nyt billede", når siden virker.`)
    }
  }
  const number = (label: string, key: 'width' | 'height') => (
    <label>{label} <input type="number" min={200} max={4000} value={size[key] || ''} onChange={(e) => setSize({ ...size, [key]: Math.round(Number(e.target.value)) })} /></label>
  )

  return (
    <Dialog title={current ? 'Ret prototype' : 'Indsæt prototype'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void finish() }}>
        <label className="stack">
          <span>Link</span>
          <input className="name" value={link} placeholder="figma.com/proto/…, din-side.vercel.app eller localhost:5173" spellCheck={false} onChange={(e) => setLink(e.target.value)} />
        </label>
        {link.trim() && !url && <p className="muted">Det ligner ikke et link til en hjemmeside.</p>}
        {isFigmaFile(url) && <p className="muted">Det er et link til selve Figma-filen. Tryk på afspil i Figma, og brug linket derfra, så kun prototypen bliver vist.</p>}
        <span>Skærmen, den er lavet til</span>
        <div className="sizes" role="group" aria-label="Skærm">
          {SIZES.map((s, i) => (
            <button type="button" key={s.name} aria-pressed={!custom && i === preset} onClick={() => { setCustom(false); setSize({ width: s.width, height: s.height }) }}>
              <i style={{ aspectRatio: `${s.width} / ${s.height}`, [s.width > s.height ? 'width' : 'height']: 34 }} />
              {s.name}<small>{s.width} × {s.height}</small>
            </button>
          ))}
          <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}><i style={{ width: 34, height: 26, borderStyle: 'dashed' }} />Egne mål<small>{custom ? `${size.width} × ${size.height}` : 'Vælg selv'}</small></button>
        </div>
        {custom && <div className="row numbers">{number('Bredde', 'width')}{number('Højde', 'height')}</div>}
        <p className="muted">Siden tror altid, at skærmen har de mål. Offstage gør den kun større eller mindre bagefter, så vh og vw passer på alle skærme.</p>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={!valid || busy}><Icon name="check" />{busy ? 'Tager et billede …' : current ? 'Gem' : 'Indsæt'}</button>
          <button type="button" disabled={!valid || busy} onClick={() => invoke('prototype_try', { page }).catch((e) => setError(String(e)))}><Icon name="join" />Åbn og log ind</button>
        </div>
      </form>
    </Dialog>
  )
}
