import { useEffect, useRef, useState } from 'react'
import type { CodeError } from '../Canvas'
import type { Code } from '../deck'
import { Dialog } from '../Dialog'
import { SharedTextarea } from '../SharedTextarea'
import { Icon } from '../ui/Icon'
import { splitBlock } from './examples'
import { VARS } from './look'

const PARTS = [['html', 'HTML'], ['css', 'CSS'], ['js', 'JavaScript']] as const
type Part = (typeof PARTS)[number][0]

/** Skriv HTML, CSS og JavaScript, og se det med det samme. Alt bliver gemt, mens du skriver. */
export function CodeDialog({ code, host, vars, run, size, onChange, onAllow, onKeep, onClose }: {
  code: Code
  /** Adressen på den isolerede side, koden kører i. */
  host: string
  vars: string
  run: boolean
  size: { w: number; h: number }
  onChange: (code: Code) => void
  onAllow: () => void
  onKeep: (name: string) => void
  onClose: () => void
}) {
  const [part, setPart] = useState<Part>('html')
  const [said, setSaid] = useState('')
  const paste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text/plain')
    const field = e.target as HTMLTextAreaElement
    const all = !field.value.trim() || (field.selectionStart === 0 && field.selectionEnd === field.value.length)
    const split = part === 'html' && all && splitBlock(text)
    if (!split) return
    e.preventDefault()
    onChange({ ...code, ...split })
    setSaid('Blokken er delt op i HTML, CSS og JavaScript.')
  }
  return (
    <Dialog title="Kode" className="coder" onClose={onClose}>
      <div className="coder-body">
        <div className="coder-write" onPaste={paste} onKeyDown={indent}>
          <div className="tabs">{PARTS.map(([id, name]) => <button key={id} aria-pressed={part === id} onClick={() => setPart(id)}>{name}{code[id].trim() && <b className="dot" aria-label="har indhold" />}</button>)}</div>
          <SharedTextarea key={part} label={PARTS.find(([id]) => id === part)![1]} code value={code[part]} placeholder={part === 'html' ? 'Skriv HTML, eller sæt en hel blok ind med HTML, CSS og JavaScript' : ''} onChange={(value) => { setSaid(''); onChange({ ...code, [part]: value }) }} />
        </div>
        <Preview code={code} host={host} vars={vars} run={run} size={size} onAllow={onAllow} />
      </div>
      <p className="muted">{said || <>Præsentationens stil: <code>{VARS.map((v) => `var(${v})`).join('  ')}</code></>}</p>
      <div className="row"><button className="primary" onClick={onClose}><Icon name="check" />Færdig</button><KeepSnippet onKeep={onKeep} /></div>
    </Dialog>
  )
}

/** Gem som snippet: knappen bliver til et felt til navnet. */
export function KeepSnippet({ disabled, onKeep }: { disabled?: boolean; onKeep: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null)
  const [kept, setKept] = useState(false)
  useEffect(() => {
    if (!kept) return
    const timer = setTimeout(() => setKept(false), 2500)
    return () => clearTimeout(timer)
  }, [kept])
  if (name === null) return <button disabled={disabled} onClick={() => setName('')}><Icon name={kept ? 'check' : 'save'} />{kept ? 'Gemt under Indsæt → Kode' : 'Gem som snippet'}</button>
  const done = () => {
    if (!name.trim()) return
    onKeep(name.trim())
    setName(null)
    setKept(true)
  }
  return (
    <form className="keep" onSubmit={(e) => { e.preventDefault(); done() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(null) } }}>
      <input autoFocus aria-label="Navn på snippet" placeholder="Navn" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <button disabled={!name.trim()}>Gem</button>
    </form>
  )
}

/** Lille visning i biblioteket. Koden kører kun, mens musen er over den. */
export function Tiny({ code, host, vars, size }: { code: Code; host: string; vars: string; size: { w: number; h: number } }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLSpanElement>(null)
  const [ready, setReady] = useState(false)
  const [near, setNear] = useState(false)
  const [run, setRun] = useState(false)
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const el = box.current!
    setScale(Math.min(el.clientWidth / size.w, el.clientHeight / size.h) * 0.92)
    const observer = new IntersectionObserver(([entry]) => { setNear(entry.isIntersecting); if (!entry.isIntersecting) setReady(false) }, { rootMargin: '200px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [size.w, size.h])
  useEffect(() => {
    const receive = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && e.data?.offstage === 'code' && e.data.type === 'host') setReady(true) }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [])
  const text = JSON.stringify([code.html, code.css, code.js])
  useEffect(() => { if (ready) frame.current?.contentWindow?.postMessage({ offstage: 'code-run', code, vars, run }, '*') }, [ready, text, vars, run])
  return (
    <span className="tiny" ref={box} onPointerEnter={() => setRun(true)} onPointerLeave={() => setRun(false)}>
      {near && <iframe ref={frame} src={host} title="" tabIndex={-1} aria-hidden sandbox="allow-scripts" style={{ width: size.w, height: size.h, transform: `translate(-50%, -50%) scale(${scale})` }} />}
    </span>
  )
}

/** Tab rykker ind i stedet for at hoppe væk. */
export function indent(e: React.KeyboardEvent) {
  const field = e.target as HTMLTextAreaElement
  if (e.key !== 'Tab' || field.tagName !== 'TEXTAREA' || e.shiftKey || field.readOnly) return
  e.preventDefault()
  document.execCommand('insertText', false, '  ')
}

export function Preview({ code, host, vars, run, size, onAllow }: { code: Code; host: string; vars: string; run: boolean; size: { w: number; h: number }; onAllow?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [again, setAgain] = useState(0)
  const [error, setError] = useState<CodeError | null>(null)
  const [space, setSpace] = useState({ w: 0, h: 0 })
  const scale = Math.min(space.w / size.w, space.h / size.h, 1.5) || 0
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSpace({ w: entry.contentRect.width, h: entry.contentRect.height }))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.offstage !== 'code') return
      if (e.data.type === 'host') setReady(true)
      else if (e.data.type === 'error') setError((old) => old ?? { message: String(e.data.message), line: Number(e.data.line) || 0 })
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [])
  const { html, css, js } = code
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => {
      setError(null)
      frame.current?.contentWindow?.postMessage({ offstage: 'code-run', code: { html, css, js }, vars, run }, '*')
    }, 350)
    return () => clearTimeout(timer)
  }, [ready, html, css, js, vars, run, again])
  return (
    <div className="coder-see">
      <div className="coder-stage" ref={box}>
        <iframe ref={frame} src={host} title="Forhåndsvisning af koden" sandbox="allow-scripts" style={{ width: size.w, height: size.h, transform: `translate(-50%, -50%) scale(${scale})` }} />
      </div>
      {run ? (
        <div className="coder-foot">
          {error ? <p className="alert" role="alert"><strong>{error.line > 0 ? `Fejl på linje ${error.line}: ` : 'Fejl: '}</strong>{error.message}</p> : <span className="spacer" />}
          <button onClick={() => setAgain((n) => n + 1)}><Icon name="reset" />Start forfra</button>
        </div>
      ) : (
        <div className="coder-foot"><p>JavaScript er slået fra, til du godkender koden.</p>{onAllow && <button onClick={onAllow}><Icon name="check" />Godkend</button>}</div>
      )}
    </div>
  )
}
