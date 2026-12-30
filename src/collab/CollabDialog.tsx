import { useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import type { Collab, Person } from './useCollab'

const initials = (name: string) => name.split(/\s+/).map((w) => [...w][0] ?? '').join('').slice(0, 2).toUpperCase()

export function Avatars({ people }: { people: Person[] }) {
  if (!people.length) return null
  return (
    <div className="avatars" aria-label={`Med lige nu: ${people.map((p) => p.name).join(', ')}`}>
      {people.slice(0, 5).map((p) => <span key={p.id} style={{ background: p.color }} title={p.name}>{initials(p.name)}</span>)}
    </div>
  )
}

type Props = {
  collab: Collab
  empty: boolean
  guarded: (proceed: () => void) => void
  onDone: () => void
}

export function CollabDialog({ collab, empty, guarded, onDone }: Props) {
  const [invitation, setInvitation] = useState('')
  const [copied, setCopied] = useState(false)
  const [viewOnly, setViewOnly] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const code = viewOnly ? collab.codes.view : collab.codes.edit
  const busy = collab.status === 'starting'

  const copy = async () => {
    field.current?.select()
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      document.execCommand('copy')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const join = async () => {
    const mine = await collab.isMine(invitation)
    if (!mine) return
    const { keep, view } = mine
    const go = async () => {
      if (await collab.join(invitation, keep, view)) onDone()
    }
    if (keep) void go()
    else guarded(go)
  }

  if (collab.active) {
    const hosting = collab.status === 'host'
    return (
      <>
        {hosting ? (
          <div className="stack">
            <p>Send koden til dem, der skal være med. De indsætter den under Kollab i deres Offstage.</p>
            <div className="tabs">
              <button aria-pressed={!viewOnly} onClick={() => setViewOnly(false)}><Icon name="edit" size={16} />Kan redigere</button>
              <button aria-pressed={viewOnly} onClick={() => setViewOnly(true)}><Icon name="eye" size={16} />Kan kun se</button>
            </div>
            <textarea ref={field} className="invite" aria-label="Kode" readOnly value={code} onFocus={(e) => e.target.select()} />
            <div className="row"><button className="primary" onClick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Kopieret' : 'Kopiér kode'}</button></div>
            <p className="muted">{viewOnly ? 'Med den her kode kan man følge med og se noter og kommentarer, men ikke ændre noget.' : 'Alle med koden kan se og ændre præsentationen.'} Din computer skal være tændt med Offstage åben imens.</p>
          </div>
        ) : (
          <p>{collab.online ? (collab.viewing ? 'Du ser med hos værten og kan ikke ændre noget.' : 'Du er forbundet til værten.') : 'Forbindelsen er væk. Offstage prøver igen, og du kan bare arbejde videre imens.'}</p>
        )}
        <div className="stack">
          <strong>Med lige nu</strong>
          <ul className="people">
            <li>{collab.name.trim() || 'Gæst'} <span className="muted">dig</span></li>
            {collab.people.map((p) => <li key={p.id}><i style={{ background: p.color }} />{p.name}</li>)}
          </ul>
        </div>
        <div className="row">
          <button onClick={() => { void collab.stop(); onDone() }}><Icon name="stop" size={15} />{hosting ? 'Stop for alle' : 'Forlad'}</button>
        </div>
      </>
    )
  }

  return (
    <>
      <label className="stack">
        <span>Dit navn</span>
        <input className="name" value={collab.name} maxLength={30} placeholder="Det, de andre ser ved din markør" onChange={(e) => collab.setName(e.target.value)} />
      </label>
      <div className="stack">
        <strong>Invitér andre til denne præsentation</strong>
        <div className="row">
          <button className="primary" disabled={busy || empty} onClick={collab.host}><Icon name="users" />{busy ? 'Et øjeblik …' : 'Start samarbejde'}</button>
        </div>
        {empty && <p className="muted">Åbn en præsentation, eller lav et slide først.</p>}
      </div>
      <div className="stack">
        <strong>Deltag med en kode</strong>
        <textarea className="invite" aria-label="Kode fra værten" spellCheck={false} placeholder="offstage-…" value={invitation} onChange={(e) => setInvitation(e.target.value)} />
        <div className="row"><button disabled={busy || !invitation.trim()} onClick={join}><Icon name="join" />{busy ? 'Forbinder …' : 'Deltag'}</button></div>
      </div>
      {collab.error && <p className="alert" role="alert">{collab.error}</p>}
    </>
  )
}
