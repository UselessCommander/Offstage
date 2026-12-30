import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { Icon } from '../ui/Icon'
import type { Ai } from './useAi'

const CLIENTS = {
  code: 'Claude Code',
  desktop: 'Claude-appen',
  cursor: 'Cursor',
} as const

export function AiPanel({ ai }: { ai: Ai }) {
  const [program, setProgram] = useState('')
  const [client, setClient] = useState<keyof typeof CLIENTS>('code')
  const [copied, setCopied] = useState(false)
  useEffect(() => void invoke<string>('ai_program').then(setProgram), [])

  const config = JSON.stringify({ mcpServers: { offstage: { command: program, args: ['--mcp'] } } }, null, 2)
  const quoted = /^[\w./:\\-]+$/.test(program) ? program : `"${program}"`
  const snippet = client === 'code' ? `claude mcp add --scope user offstage -- ${quoted} --mcp` : config
  const steps = {
    code: 'Kør denne linje i terminalen, og start en ny Claude Code-session.',
    desktop: 'Åbn Claude på Mac eller Windows. Gå til Indstillinger, Udvikler, Rediger konfiguration. Indsæt dette i filen, og genstart Claude.',
    cursor: 'Indsæt dette i filen ~/.cursor/mcp.json, og slå offstage til under MCP i Cursors indstillinger.',
  }[client]

  const copy = async () => {
    await navigator.clipboard.writeText(snippet)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="pad ai">
      <p>Forbind Claude eller Cursor, så de kan læse, lave og rette slides i den præsentation, du har åben. Du ser ændringerne med det samme og kan fortryde dem.</p>
      <label className="switch">
        <input type="checkbox" checked={ai.on} onChange={(e) => void ai.toggle(e.target.checked)} />
        Giv AI adgang til den åbne præsentation
      </label>
      {ai.error && <p className="alert" role="alert">{ai.error}</p>}
      {ai.on && (
        <div className="stack">
          <strong>{ai.used ? 'Forbundet' : 'Forbind første gang'}</strong>
          <div className="tabs">
            {(Object.keys(CLIENTS) as (keyof typeof CLIENTS)[]).map((c) => (
              <button key={c} aria-pressed={client === c} onClick={() => setClient(c)}>{CLIENTS[c]}</button>
            ))}
          </div>
          <p>{steps}</p>
          {client !== 'code' && <p className="muted">Har filen allerede andre servere, så tilføj kun delen med offstage.</p>}
          <pre className="snippet">{snippet}</pre>
          <div className="row"><button className="primary" onClick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Kopieret' : 'Kopiér'}</button></div>
        </div>
      )}
      <p className="muted">Det, AI'en læser, bliver sendt til det firma, der står bag den. Slå adgangen fra, når du arbejder med noget fortroligt.</p>
    </div>
  )
}
