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

// ---------- Kode på almindelige elementer ----------

/** Gør CSS'en til kun at gælde elementet og det, der ligger i det. `element` og `:scope` er elementet selv. */
export function sfScope(css, id) {
  const own = `[data-sf-c="${id}"]`.repeat(4)
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const holder = document.createElement('style')
  holder.media = 'not all'
  holder.textContent = text.includes('{') ? text.replace(/(^|[\s,>+~(}])element(?=[\s,>+~:.#[{)])/g, '$1:scope') : `:scope{${text}}`
  document.head.append(holder)
  const names = new Set()
  const split = (selector) => {
    const parts = ['']
    let depth = 0
    for (const c of selector) {
      if (c === '(' || c === '[') depth++
      if (c === ')' || c === ']') depth--
      if (c === ',' && !depth) parts.push('')
      else parts[parts.length - 1] += c
    }
    return parts.map((p) => p.trim())
  }
  const scoped = (selector) => split(selector).flatMap((s) => {
    const whole = s.replace(/^(:root|html|body)(?=$|[\s:.>[])/, ':scope')
    if (/:scope|&/.test(whole)) return whole.replace(/:scope|&/g, own)
    const at = whole.search(/::|:(before|after|first-letter|first-line)\b/)
    return [`${own} ${whole}`, at < 0 ? whole + own : whole.slice(0, at) + own + whole.slice(at)]
  }).join(',')
  const find = (rules) => { for (const r of rules) r.type === 7 ? names.add(r.name) : r.cssRules && r.type !== 1 && find(r.cssRules) }
  const renamed = (body) => body.replace(/(animation(?:-name)?\s*:)([^;}]+)/g, (_, start, value) => start + value.replace(/[\w-]+/g, (w) => (names.has(w) ? `${w}-${id}` : w)))
  const print = (rules) => [...rules].map((r) => {
    if (r.type === 1) return `${scoped(r.selectorText)}{${renamed(r.cssText.slice(r.cssText.indexOf('{') + 1, r.cssText.lastIndexOf('}')))}}`
    if (r.type === 7) return r.cssText.replace(/^(@[\w-]*keyframes\s+)[^\s{]+/, `$1${r.name}-${id}`)
    if (r.cssRules) return `${r.cssText.slice(0, r.cssText.indexOf('{'))}{${print(r.cssRules)}}`
    return r.cssText
  }).join('\n')
  let out = ''
  try {
    find(holder.sheet.cssRules)
    out = print(holder.sheet.cssRules)
  } finally {
    holder.remove()
  }
  return out
}

/** Kører kode på elementer, mens der præsenteres. Elementerne selv bliver aldrig rørt: koden får en kopi. */
export function sfCodeElements(setup, root) {
  const states = new Map()
  const urls = new Map()
  const PLACE = ['position', 'left', 'top', 'right', 'bottom', 'inset', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'rotate', 'scale', 'translate', 'transform', 'z-index', 'flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-self', 'justify-self', 'order', 'float']
  const LOOK = ['display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'align-content', 'justify-items', 'row-gap', 'column-gap', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-decoration-line', 'white-space',
    'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'background-clip', '-webkit-text-fill-color', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'text-shadow', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'opacity', 'object-fit', 'object-position', 'clip-path', 'filter', 'list-style-type', 'fill', 'stroke', 'stroke-width', 'overflow-x', 'overflow-y']
  const read = (el, names) => { const s = getComputedStyle(el); return names.map((n) => s.getPropertyValue(n)) }
  const sheet = (text) => {
    const style = document.createElement('style')
    style.textContent = text
    document.head.append(style)
    return style
  }

  /** En usynlig holder tager plads, rotation og lag, så koden frit kan flytte og skalere elementet i den. */
  function prepare() {
    for (const el of root().querySelectorAll('[data-code]:not([data-code-box])')) {
      const id = el.getAttribute('data-code')
      const code = setup.codes[id]
      if (!setup.run || !code || states.has(id) || (!code.css.trim() && !code.js.trim())) continue
      const s = getComputedStyle(el)
      const state = { id, code, plain: el, holder: null, live: null, copy: null, base: null, style: null, started: false, failed: false }
      const vars = setup.vars.split(';').filter((v) => !s.getPropertyValue(v.slice(0, v.indexOf(':'))).trim()).join(';')
      const copy = el.cloneNode(true)
      copy.setAttribute('data-sf-c', id)
      state.copy = copy
      let rules = `[data-sf-c="${id}"]{${vars}}`
      if (!/^(table|list-item|inline$|contents|none|ruby)/.test(s.display)) {
        const nodes = [el, ...el.querySelectorAll('*')].slice(0, 400)
        const before = nodes.map((n) => read(n, LOOK))
        const holder = state.holder = document.createElement('sf-holder')
        // Oplæggets egne regler må ikke ramme holderen.
        holder.style.all = 'unset'
        const box = el.getBoundingClientRect()
        const size = (name, sides, whole) => {
          const inner = parseFloat(s.getPropertyValue(name))
          if (!Number.isFinite(inner)) return whole ?? box[name]
          return s.boxSizing === 'border-box' ? inner : sides.reduce((sum, side) => sum + (parseFloat(s.getPropertyValue(`padding-${side}`)) || 0) + (parseFloat(s.getPropertyValue(`border-${side}-width`)) || 0), inner)
        }
        // Med decimaler, ellers kan en tekst knække over på en ny linje.
        const [w, h] = [size('width', ['left', 'right'], el.offsetWidth), size('height', ['top', 'bottom'], el.offsetHeight)]
        const free = s.position === 'absolute' || s.position === 'fixed'
        const kept = Object.fromEntries(['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'rotate', 'scale', 'translate', 'transform', 'transformOrigin', 'zIndex', 'alignSelf', 'justifySelf', 'order', 'cssFloat', 'gridRowStart', 'gridRowEnd', 'gridColumnStart', 'gridColumnEnd', 'verticalAlign'].map((n) => [n, s[n]]))
        Object.assign(holder.style, kept, { position: free ? s.position : 'relative', left: s.left, top: s.top, width: `${w}px`, height: `${h}px`, boxSizing: 'border-box', flex: '0 0 auto', display: s.display.startsWith('inline') ? 'inline-block' : 'block' })
        // Stilen fra elementet flyttes til en regel, så koden kan ændre den uden !important.
        const triple = `[data-sf-c="${id}"]`.repeat(3)
        const own = [...copy.style].filter((n) => !PLACE.includes(n)).map((n) => `${n}:${copy.style.getPropertyValue(n)}${copy.style.getPropertyPriority(n) ? '!important' : ''}`)
        const rest = 'position:relative;left:auto;top:auto;right:auto;bottom:auto;box-sizing:border-box;width:100%;height:100%;min-width:0;min-height:0;max-width:none;max-height:none;margin:0;rotate:none;scale:none;translate:none;transform:none;z-index:auto'
        copy.removeAttribute('style')
        rules += `${triple}{${rest};${own.join(';')}}`
        el.replaceWith(holder)
        holder.append(copy)
        const first = sheet(rules)
        // Regler som ".kort > h2" rammer ikke gennem holderen, så forskellen lægges til.
        ;[copy, ...copy.querySelectorAll('*')].slice(0, 400).forEach((node, i) => {
          const now = read(node, LOOK)
          const lost = LOOK.flatMap((n, k) => (now[k] === before[i][k] ? [] : [`${n}:${before[i][k]}`]))
          if (!lost.length) return
          if (i) node.setAttribute('data-sf-n', `${id}-${i}`)
          rules += `${i ? `[data-sf-n="${id}-${i}"]`.repeat(3) : triple}{${lost.join(';')}}`
        })
        first.textContent = rules
        state.base = first
      } else {
        el.replaceWith(copy)
        state.base = sheet(rules)
      }
      state.live = copy
      state.copy = copy.cloneNode(true)
      states.set(id, state)
    }
  }

  function reset(state) {
    if (!state.started) return
    const fresh = state.copy.cloneNode(true)
    fresh.toggleAttribute('data-sf-off', state.live.hasAttribute('data-sf-off'))
    if (state.holder) state.holder.replaceChildren(fresh)
    else state.live.replaceWith(fresh)
    state.live = fresh
    state.style?.remove()
    state.style = null
    state.started = false
  }
  /** Går koden i stykker, kommer det rigtige element tilbage. Publikum ser aldrig fejlen. */
  function fail(state, message, line) {
    if (state.failed) return
    state.failed = true
    state.plain.toggleAttribute('data-sf-off', state.live.hasAttribute('data-sf-off'))
    ;(state.holder ?? state.live).replaceWith(state.plain)
    state.style?.remove()
    state.base?.remove()
    parent.postMessage({ offstage: 'code-fail', id: state.id, message: String(message).slice(0, 400), line: Math.max(0, line - 1) || 0 }, '*')
  }
  const lineOf = (error) => Number(String(error?.stack ?? '').match(/blob:[^\s)]*?:(\d+)/)?.[1] ?? error?.line) || 0

  function start(state) {
    if (state.failed || state.live.closest('[data-sf-off]')) return
    reset(state)
    state.started = true
    try {
      if (state.code.css.trim()) state.style = sheet(sfScope(state.code.css, state.id))
    } catch (e) { return fail(state, e.message, 0) }
    if (!state.code.js.trim()) return
    const live = state.live
    const key = `sf${Math.random().toString(36).slice(2)}`
    window[key] = (work) => {
      delete window[key]
      if (state.live !== live || state.failed) return
      work(live).catch((e) => fail(state, e?.message ?? e, lineOf(e)))
    }
    const script = document.createElement('script')
    script.src = URL.createObjectURL(new Blob([`${key}(async function (element) {\n${state.code.js}\n})`], { type: 'text/javascript' }))
    urls.set(script.src, state)
    script.onload = script.onerror = () => script.remove()
    document.head.append(script)
  }
  addEventListener('error', (e) => {
    const state = urls.get(e.filename)
    if (!state) return
    e.preventDefault()
    e.stopImmediatePropagation()
    fail(state, e.message, e.lineno)
  }, true)
  addEventListener('unhandledrejection', (e) => {
    const found = [...urls].find(([url]) => String(e.reason?.stack ?? '').includes(url))
    if (!found) return
    e.preventDefault()
    fail(found[1], e.reason.message, lineOf(e.reason))
  })

  const at = (target) => [...states.values()].find((s) => !s.failed && (s.holder ?? s.live).contains(target))
  addEventListener('click', (e) => {
    const state = at(e.target)
    if (!state) return
    if (e.isTrusted) parent.postMessage({ offstage: 'code-input', id: '', x: e.clientX / innerWidth, y: e.clientY / innerHeight }, '*')
    if (state.code.start === 'click') start(state)
  }, true)
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'code-do' || e.data.id) return
    document.elementFromPoint(e.data.x * innerWidth, e.data.y * innerHeight)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: e.data.x * innerWidth, clientY: e.data.y * innerHeight }))
  })
  let over = null
  addEventListener('pointerover', (e) => {
    const state = at(e.target) ?? null
    if (state === over) return
    if (over?.code.start === 'hover' && !over.failed) reset(over)
    over = state
    if (state?.code.start === 'hover') start(state)
  }, true)

  return {
    prepare,
    /** Når slidet eller elementet kommer frem. */
    shown: (el) => states.forEach((s) => {
      if (s.started || (el && !el.contains(s.live) && !(s.holder ?? s.live).contains(el))) return
      if (!s.code.start || s.code.start === 'show' || (el && s.code.start === 'next')) start(s)
    }),
    /** Det klik, som koden venter på. `of` er elementet, som det så ud, da klikkene blev talt. */
    step: (of, on) => { const s = states.get(of.getAttribute('data-code')); if (s && !s.failed) on ? start(s) : reset(s) },
    only: (id) => { const s = states.get(id); if (s) start(s) },
    used: () => [...states.values()].some((s) => s.started || s.failed),
  }
}
