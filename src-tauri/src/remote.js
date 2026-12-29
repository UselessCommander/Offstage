// Kører i prototype-vinduet. Udfører det, der bliver gjort på livebilledet på din egen skærm,
// og sender Esc og clickeren tilbage til Offstage, hvis vinduet selv har fokus.
(() => {
  const TOKEN = '__TOKEN__'
  if (window.top !== window && !/^https?:$/.test(location.protocol) && location.protocol !== 'about:') return

  const tell = (word) => { try { window.location.assign(`offstage-signal:${word}`) } catch { /* siden blokerer det */ } }
  if (window.top === window) {
    addEventListener('keydown', (e) => {
      if (!e.isTrusted || !['Escape', 'PageDown', 'PageUp'].includes(e.key)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      tell(e.key)
    }, true)
  }

  let pressed = null
  let over = null
  let wheel = null
  const deepest = (x, y) => {
    let el = document.elementFromPoint(x, y)
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y)
      if (!inner || inner === el) break
      el = inner
    }
    return el
  }
  /** Ligger punktet i en iframe, skal den selv klare det. */
  const pass = (el, m) => {
    if (el?.tagName !== 'IFRAME') return false
    const r = el.getBoundingClientRect()
    el.contentWindow?.postMessage({ offstage: TOKEN, m: { ...m, x: m.x - r.left - el.clientLeft, y: m.y - r.top - el.clientTop } }, '*')
    return true
  }
  const mouse = (el, type, m, extra = {}) => {
    const pointer = type.startsWith('pointer')
    const options = {
      bubbles: !/enter|leave/.test(type), cancelable: true, composed: true, view: window, clientX: m.x, clientY: m.y, screenX: m.x, screenY: m.y,
      button: 0, buttons: m.type === 'down' || (m.type === 'move' && pressed) ? 1 : 0, detail: pointer ? 0 : 1, shiftKey: !!m.shift, altKey: !!m.alt, metaKey: !!m.meta, ctrlKey: !!m.ctrl, ...extra,
    }
    return el.dispatchEvent(pointer ? new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...options }) : new MouseEvent(type, options))
  }
  const field = (el) => el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable=true]')

  function move(m) {
    const el = deepest(m.x, m.y)
    if (pass(el, m)) return
    const target = pressed?.el.isConnected && pressed.drag ? pressed.el : el
    if (!el || !target) return
    if (over !== el) {
      if (over?.isConnected) for (const type of ['pointerout', 'mouseout']) mouse(over, type, m, { relatedTarget: el })
      for (let old = over; old && !old.contains(el); old = old.parentElement) for (const type of ['pointerleave', 'mouseleave']) mouse(old, type, m)
      for (const type of ['pointerover', 'mouseover']) mouse(el, type, m, { relatedTarget: over })
      for (let now = el; now && !now.contains(over); now = now.parentElement) for (const type of ['pointerenter', 'mouseenter']) mouse(now, type, m)
      over = el
    }
    mouse(target, 'pointermove', m)
    mouse(target, 'mousemove', m)
    const slider = pressed?.el.closest?.('input[type=range]')
    if (slider) slide(slider, m)
  }
  function slide(el, m) {
    const r = el.getBoundingClientRect()
    const min = Number(el.min || 0)
    const max = Number(el.max || 100)
    write(el, String(min + Math.max(0, Math.min(1, (m.x - r.left) / r.width)) * (max - min)))
  }
  function down(m) {
    move(m)
    const el = deepest(m.x, m.y)
    if (!el || pass(el, m)) return
    pressed = { el, drag: true }
    mouse(el, 'pointerdown', m)
    const allowed = mouse(el, 'mousedown', m)
    if (allowed) {
      const target = field(el) ?? el.closest('a[href], button, [tabindex], summary') ?? null
      target ? target.focus({ preventScroll: true }) : document.activeElement?.blur?.()
    }
    const slider = el.closest('input[type=range]')
    if (slider) slide(slider, m)
  }
  function up(m) {
    const el = deepest(m.x, m.y)
    if (pass(el, m)) return
    const start = pressed
    pressed = null
    if (!el) return
    mouse(el, 'pointerup', m)
    mouse(el, 'mouseup', m)
    if (!start?.el.isConnected) return
    let common = start.el
    while (common && !common.contains(el)) common = common.parentElement
    // Et ægte klik følger links, sætter flueben og sender formularer.
    if (common) mouse(common, 'click', m)
  }
  function scroll(m) {
    let el = deepest(m.x, m.y)
    if (pass(el, m)) return
    if (el && !el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, view: window, clientX: m.x, clientY: m.y, deltaX: m.dx, deltaY: m.dy }))) return
    const can = (e) => {
      const s = getComputedStyle(e)
      const y = m.dy && /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && (m.dy > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0)
      const x = m.dx && /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && (m.dx > 0 ? e.scrollLeft + e.clientWidth < e.scrollWidth - 1 : e.scrollLeft > 0)
      return x || y
    }
    // Bliv ved det samme felt, så siden ikke begynder at rulle midt i bevægelsen.
    if (wheel && performance.now() - wheel.at < 250 && wheel.el.isConnected) el = wheel.el
    else while (el && el !== document.documentElement && el !== document.body && !can(el)) el = el.parentElement ?? el.getRootNode().host ?? null
    const root = document.scrollingElement ?? document.documentElement
    const target = !el || el === document.body || el === document.documentElement ? root : el
    wheel = { el: target, at: performance.now() }
    target.scrollBy({ left: m.dx, top: m.dy, behavior: 'instant' })
  }

  /** React og andre lytter efter, at værdien bliver sat gennem browserens egen metode. */
  function write(el, value) {
    const kind = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(kind.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const focused = () => {
    let el = document.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return el ?? document.body
  }
  function key(m) {
    const el = focused()
    if (el?.tagName === 'IFRAME') return void el.contentWindow?.postMessage({ offstage: TOKEN, m }, '*')
    const options = { bubbles: true, cancelable: true, composed: true, view: window, key: m.key, code: m.code, shiftKey: !!m.shift, altKey: !!m.alt, metaKey: !!m.meta, ctrlKey: !!m.ctrl }
    const go = el.dispatchEvent(new KeyboardEvent('keydown', options))
    if (go && !m.meta && !m.ctrl) type(el, m)
    el.dispatchEvent(new KeyboardEvent('keyup', options))
  }
  function type(el, m) {
    const text = m.key.length === 1 ? m.key : ''
    const input = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    const plain = input && !/^(checkbox|radio|range|button|submit|reset|file|color)$/.test(el.type)
    if (m.key === 'Tab') return next(m.shift ? -1 : 1)
    if (plain || el.isContentEditable) {
      if (el.readOnly || el.disabled) return
      if (m.key === 'Enter' && el instanceof HTMLInputElement) return el.form?.requestSubmit()
      const command = text ? ['insertText', text] : { Enter: ['insertLineBreak'], Backspace: ['delete'], Delete: ['forwardDelete'] }[m.key]
      if (command) {
        if (document.execCommand(command[0], false, command[1])) return
        if (!plain) return
        // Mail- og talfelter har ingen markør, man kan læse.
        if (text) write(el, el.value + text)
        else if (m.key === 'Backspace') write(el, el.value.slice(0, -1))
        return
      }
      if (plain && el.selectionStart !== null && /^(ArrowLeft|ArrowRight|Home|End)$/.test(m.key)) {
        const at = { ArrowLeft: el.selectionStart - 1, ArrowRight: el.selectionEnd + 1, Home: 0, End: el.value.length }[m.key]
        el.setSelectionRange(Math.max(0, at), Math.max(0, at))
      }
      return
    }
    if (m.key === 'Enter' || (m.key === ' ' && !el.matches('a'))) if (el.matches?.('a[href], button, input, summary, [role=button]')) return el.click()
    const by = { ArrowDown: 80, ArrowUp: -80, ' ': innerHeight * 0.85 }[m.key]
    if (by) (document.scrollingElement ?? document.documentElement).scrollBy({ top: by, behavior: 'smooth' })
  }
  function next(by) {
    const all = [...document.querySelectorAll('a[href], button, input, textarea, select, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length)
    all[(all.indexOf(focused()) + by + all.length) % all.length]?.focus()
  }

  const run = (m) => ({ move, down, up, scroll, key })[m.type]?.(m)
  if (window.top === window) {
    Object.defineProperty(window, '__offstageRemote', {
      value: (token, m) => { if (token === TOKEN) run(m) },
      writable: false, configurable: false, enumerable: false,
    })
  }
  addEventListener('message', (e) => {
    if (e.data?.offstage !== TOKEN) return
    e.stopImmediatePropagation()
    if (e.source === window.parent && window.parent !== window) run(e.data.m)
  }, true)
})()
