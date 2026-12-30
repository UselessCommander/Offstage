/** Et kodeelement er en isoleret side i slidet. Koden ligger ved siden af slidets HTML, og elementet peger på den med data-code. */

/** Kører inde i kodens egen side: melder fejl, klik og de taster, der styrer præsentationen. */
export function sfInner() {
  const up = (type, data = {}) => parent.postMessage({ offstage: 'code', type, ...data }, '*')
  const fail = (message, at) => up('error', { message: String(message).slice(0, 400), line: at || 0 })
  addEventListener('error', (e) => {
    if (e.message) fail(e.message, String(e.filename).startsWith('blob:') ? e.lineno : 0)
    else if (e.target !== window) fail(`Kunne ikke hente ${e.target.src || e.target.href || 'en fil'}`, 0)
    e.preventDefault()
  }, true)
  addEventListener('unhandledrejection', (e) => {
    fail(e.reason?.message ?? e.reason, 0)
    e.preventDefault()
  })
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Escape']
  addEventListener('keydown', (e) => {
    if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return
    if (e.key !== 'Escape' && e.target.closest?.('input, textarea, select, [contenteditable]')) return
    e.preventDefault()
    e.stopImmediatePropagation()
    up('key', { key: e.key })
  }, true)
  addEventListener('click', (e) => {
    if (e.target.closest?.('a[href]')) e.preventDefault()
    if (e.isTrusted) up('click', { x: e.clientX / innerWidth, y: e.clientY / innerHeight })
  }, true)
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'code-do') return
    const at = { clientX: e.data.x * innerWidth, clientY: e.data.y * innerHeight, bubbles: true, cancelable: true }
    const target = document.elementFromPoint(at.clientX, at.clientY)
    if (!target) return
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) target.dispatchEvent(new (type.startsWith('p') ? PointerEvent : MouseEvent)(type, at))
    if (target.click) target.click()
    else target.dispatchEvent(new MouseEvent('click', at))
  })
}

/** Hele siden til srcdoc. `run` er falsk i miniaturer, og når koden ikke er godkendt endnu. */
export function sfCodeDoc(code, { run, faces = '', vars = '', still = false }) {
  const css = code.css.replace(/<\/(?=style)/gi, '<\\/')
  const before = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">${faces}<style>:root{${vars}}html,body{margin:0;width:100%;height:100%;background:transparent}`
    + `body{overflow:hidden;color:var(--text);font:400 32px/1.35 var(--font-body)}*{box-sizing:border-box}:where(h1,h2,h3){margin:0;font-family:var(--font-heading);line-height:1.1}</style>`
    + `<style>${css}</style>${still ? '<style>*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important;animation-fill-mode:both!important;transition:none!important}</style>' : ''}`
  if (!run) return `${before}</head><body>${code.html}</body></html>`
  // Som sin egen fil. I en isoleret side siger browseren ellers kun "Script error." uden at sige hvor.
  const js = JSON.stringify(code.js).replace(/</g, '\\u003c')
  const load = `document.write('<script src="' + URL.createObjectURL(new Blob([${js}], { type: 'text/javascript' })) + '"><\\/script>')`
  return `${before}<script>(${sfInner})()</script></head><body>${code.html}${code.js.trim() ? `<script>${load}</script>` : ''}</body></html>`
}

/** Skygge-DOM, så intet af det kommer med, når slidets HTML gemmes. */
export function sfCodeRoot(el) {
  const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
  if (!root.firstChild) root.innerHTML = '<style>:host{display:block;position:relative;overflow:hidden}iframe{position:absolute;left:0;top:0;border:0;background:transparent;color-scheme:light;transform-origin:0 0}</style>'
  return root
}
export function sfCodeFrame(el, sandbox) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', sandbox)
  frame.title = 'Kode'
  sfCodeSize(el, frame)
  return frame
}
/** Trækkes der i et hjørne, bliver indholdet større. Ellers får koden mere plads. */
export function sfCodeSize(el, frame) {
  const scale = Number(el.getAttribute('data-code-scale')) || 1
  Object.assign(frame.style, { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})` })
}

/** Styrer kodeelementerne på et slide under præsentation. */
export function sfCodeBoxes(setup, root) {
  const running = new Map()
  const boxes = () => [...root().querySelectorAll('[data-code-box]')].filter((el) => setup.codes[el.getAttribute('data-code')])
  const page = (el, run, still = false) => sfCodeDoc(setup.codes[el.getAttribute('data-code')], { ...setup, run, still })
  /** Et stillbillede uden JavaScript, så pladsen aldrig er tom. */
  function rest(el) {
    running.delete(el)
    const frame = sfCodeFrame(el, '')
    frame.srcdoc = page(el, false)
    const shadow = sfCodeRoot(el)
    shadow.querySelectorAll('iframe').forEach((f) => f.remove())
    shadow.append(frame)
  }
  function start(el) {
    if (!setup.run || running.has(el) || el.closest('[data-sf-off]')) return
    const shadow = sfCodeRoot(el)
    const old = [...shadow.querySelectorAll('iframe')]
    const frame = sfCodeFrame(el, 'allow-scripts')
    frame.srcdoc = page(el, true)
    frame.addEventListener('load', () => old.forEach((f) => f.remove()), { once: true })
    running.set(el, frame)
    shadow.append(frame)
  }
  addEventListener('message', (e) => {
    const m = e.data
    if (e.source === parent && m?.offstage === 'code-do' && m.id) {
      for (const [el, frame] of running) if (el.getAttribute('data-code') === m.id) frame.contentWindow?.postMessage({ offstage: 'code-do', x: m.x, y: m.y }, '*')
      return
    }
    if (m?.offstage !== 'code') return
    const found = [...running].find(([, frame]) => frame.contentWindow === e.source)
    if (!found) return
    if (m.type === 'key') parent.postMessage({ offstage: 'key', key: String(m.key) }, '*')
    else if (m.type === 'click') parent.postMessage({ offstage: 'code-input', id: found[0].getAttribute('data-code'), x: Number(m.x), y: Number(m.y) }, '*')
  })
  return {
    rest: () => boxes().forEach(rest),
    start: (el) => (el ? el.hasAttribute('data-code-box') && setup.codes[el.getAttribute('data-code')] && start(el) : boxes().forEach(start)),
    stop: (el) => [...running.keys()].filter((e) => !el || e === el || el.contains(e)).forEach(rest),
    still: () => boxes().forEach((el) => {
      const frame = sfCodeFrame(el, '')
      frame.srcdoc = page(el, false, true)
      sfCodeRoot(el).append(frame)
    }),
  }
}

/** Værtssiden i editoren. Den har ingen CSP, så koden kan køre uden at resten af lærredet må. */
export function sfCodeHost(faces) {
  let frame = null
  addEventListener('message', (e) => {
    if (e.source === parent && e.data?.offstage === 'code-run') {
      frame?.remove()
      frame = document.createElement('iframe')
      frame.setAttribute('sandbox', e.data.run ? 'allow-scripts' : '')
      frame.title = 'Kode'
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:transparent;color-scheme:light'
      frame.srcdoc = sfCodeDoc(e.data.code, { run: e.data.run, vars: e.data.vars, faces })
      document.body.append(frame)
    } else if (frame && e.source === frame.contentWindow && e.data?.offstage === 'code') parent.postMessage(e.data, '*')
  })
  parent.postMessage({ offstage: 'code', type: 'host' }, '*')
}
