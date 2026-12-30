import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useState } from 'react'
import { previewUrl } from './deck'
import logo from './logo.svg'
import { Icon, Tool } from './ui/Icon'
import type { useUpdate } from './useUpdate'
import { SlideFrame } from './SlideFrame'

type Card = { id: string; kind: 'template' | 'builtin' | 'recent'; title: string; slide: [string, string, number | null] | null; version: number }
type Recent = Card & { path: string; folder: string; opened: number; favorite: boolean; exists: boolean }
type Page = { templates: Card[]; recent: Recent[] }

type Props = {
  updates: ReturnType<typeof useUpdate>
  onUpdate: () => void
  /** Titlen på det, der allerede er åbent. */
  current: string | null
  onBack: () => void
  onBlank: () => void
  onTemplate: (card: { kind: string; id: string }) => void
  onOpen: (path: string) => void
  onOpenFile: () => void
  onImport: () => void
  onPaste: () => void
  onJoin: () => void
  onExample: () => void
  onError: (message: string) => void
}

function when(ms: number) {
  const date = new Date(ms)
  const now = new Date()
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000)
  const time = date.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })
  if (days === 0) return `I dag ${time}`
  if (days === 1) return `I går ${time}`
  return date.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

function Preview({ card }: { card: Card }) {
  return <span className="preview">{card.slide && <SlideFrame url={previewUrl(card.kind, card.id, card.slide, card.version)} title={card.title} still />}</span>
}

export function StartPage(props: Props) {
  const { onError } = props
  const [page, setPage] = useState<Page | null>(null)
  const [tab, setTab] = useState<'recent' | 'favorites'>('recent')
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)

  const refresh = useCallback(() => invoke<Page>('start_page').then(setPage, (e) => onError(String(e))), [onError])
  useEffect(() => void refresh(), [refresh])
  const run = (command: string, args: Record<string, unknown>) =>
    invoke(command, args).then(refresh, (e) => onError(String(e)))

  if (!page) return null
  const words = query.trim().toLowerCase()
  const files = page.recent.filter((r) =>
    (tab === 'recent' || r.favorite) && (!words || `${r.title} ${r.folder}`.toLowerCase().includes(words)))

  return (
    <div className="start">
      <nav className="wing" aria-label="Kom i gang">
        <div className="brand"><img src={logo} alt="" width={40} height={40} /><strong>Offstage</strong></div>
        {props.current !== null && <button className="on" onClick={props.onBack}><Icon name="left" /><span>Tilbage til {props.current || 'præsentationen'}</span></button>}
        <button onClick={props.onBlank}><Icon name="fileNew" />Ny præsentation</button>
        <button onClick={props.onOpenFile}><Icon name="open" />Åbn fil</button>
        <button onClick={props.onImport}><Icon name="html" />Importér HTML</button>
        <button onClick={props.onPaste}><Icon name="code" />Indsæt kode</button>
        <button onClick={props.onJoin}><Icon name="users" />Deltag i Kollab</button>
        <span className="spacer" />
        {props.updates.update && <button className="light" onClick={props.onUpdate}><Icon name="download" />Opdatér til {props.updates.update.version}</button>}
        <button onClick={() => void props.updates.check(true).then((found) => found && props.onUpdate())}><Icon name="refresh" />Søg efter opdatering</button>
        <label><input type="checkbox" checked={props.updates.automatic} onChange={props.updates.toggle} />Søg selv, når appen åbner</label>
        <p>Version {props.updates.version}{props.updates.status && <span role="status">{props.updates.status}</span>}</p>
      </nav>
      <div className="start-main">
      <section>
        <h1>Start en ny præsentation</h1>
        <ul className="templates">
          <li>
            <button className="card" onClick={props.onBlank}><span className="preview blank"><Icon name="plus" size={30} /></span><span className="name">Tom præsentation</span></button>
          </li>
          {page.templates.map((t) => (
            <li key={t.kind + t.id}>
              <button className="card" onClick={() => props.onTemplate(t)}><Preview card={t} /><span className="name">{t.title}</span></button>
              {t.kind === 'template' && (
                deleting === t.id ? (
                  <span className="confirm">
                    <button className="quiet" onClick={() => { setDeleting(null); void run('template_delete', { id: t.id }) }}>Slet skabelon</button>
                    <button className="quiet" onClick={() => setDeleting(null)}>Behold</button>
                  </span>
                ) : (
                  <span className="mine">
                    <span className="muted">Din skabelon</span>
                    <Tool icon="trash" size={16} label={`Slet skabelonen ${t.title}`} onClick={() => setDeleting(t.id)} />
                  </span>
                )
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="files">
        <div className="files-head">
          <div className="tabs">
            <button aria-pressed={tab === 'recent'} onClick={() => setTab('recent')}><Icon name="history" size={17} />Seneste</button>
            <button aria-pressed={tab === 'favorites'} onClick={() => setTab('favorites')}><Icon name="star" size={17} />Favoritter</button>
          </div>
          <span className="spacer" />
          {page.recent.length > 5 && <input type="search" placeholder="Søg i filer" aria-label="Søg i filer" value={query} onChange={(e) => setQuery(e.target.value)} />}
        </div>
        {files.length ? (
          <ul>
            {files.map((r) => (
              <li key={r.id} className={r.exists ? '' : 'gone'}>
                <button className="file" disabled={!r.exists} onClick={() => props.onOpen(r.path)} title={r.path}>
                  <Preview card={r} />
                  <span className="text">
                    <span className="name">{r.title}</span>
                    <span className="muted">{r.exists ? r.folder : 'Filen er flyttet eller slettet'}</span>
                  </span>
                  <span className="muted when">{when(r.opened)}</span>
                </button>
                <Tool icon="star" className="star" pressed={r.favorite} label={r.favorite ? `Fjern ${r.title} fra favoritter` : `Gør ${r.title} til favorit`} onClick={() => run('recent_favorite', { id: r.id, on: !r.favorite })} />
                <Tool icon="close" label={`Fjern ${r.title} fra listen. Filen bliver ikke slettet`} onClick={() => run('recent_remove', { id: r.id })} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="none">
            {words ? 'Ingen filer passer til din søgning.'
              : tab === 'favorites' ? 'Tryk på stjernen ud for en fil for at beholde den her.'
              : 'Dine præsentationer dukker op her, når du har gemt eller åbnet dem.'}
            {!words && tab === 'recent' && <button className="quiet" onClick={props.onExample}><Icon name="eye" />Se et eksempel</button>}
          </p>
        )}
      </section>
      </div>
    </div>
  )
}
