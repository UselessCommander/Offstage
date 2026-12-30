(() => {
  const W = 1920
  const H = 1080
  const TEXT_TAGS = 'H1 H2 H3 H4 H5 H6 P LI BLOCKQUOTE FIGCAPTION TD TH BUTTON LABEL A SPAN'.split(' ')
  const TEXT_STYLES = ['color', 'font-family', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing']
  const TEMPORARY = ['data-sf-show', 'data-sf-cls', 'data-sf-block', 'contenteditable', 'spellcheck']

  let selected = []
  let editing = null
  let range = null
  let scale = 1
  let lastHtml = ''
  let source = ''
  let clip = null
  // Samarbejde: hvilken udgave lærredet viser, og hvor mange ændringer det selv har sendt.
  let live = false
  let rev = 0
  let seq = 0
  let postponed = null
  let composing = false
  let gestureId = ''
  let peers = []

  const send = (type, data = {}) => parent.postMessage({ offstage: 'canvas', type, ...data }, '*')
  const css = (el) => getComputedStyle(el)
  const px = (value) => parseFloat(value) || 0
  const mac = /Mac/.test(navigator.userAgent)
  const round = (n) => Math.round(n * 10) / 10

  // ---------- Indhold ----------

  const roots = () => sfNodes().filter((n) => n.nodeType === 1 && !/^(SCRIPT|STYLE|LINK)$/.test(n.tagName))
  const slideRoot = () => {
    const all = roots()
    return all.length === 1 && !isText(all[0]) && !isMedia(all[0]) ? all[0] : null
  }
  const inside = (el) => roots().some((r) => r.contains(el))
  const isChart = (el) => el.hasAttribute('data-chart')
  const isPrototype = (el) => el.hasAttribute('data-prototype')
  const isCode = (el) => el.hasAttribute('data-code-box')
  const isCrop = (el) => el.hasAttribute('data-crop')
  const isMedia = (el) => isCrop(el) || /^(IMG|PICTURE|VIDEO|AUDIO|CANVAS|IFRAME|svg)$/.test(el.tagName) || isPrototype(el) || isChart(el) || isCode(el)
  /** Skaleres som tekst: hjørnerne ændrer størrelsen, og siderne ændrer bredden. */
  const isFlowing = (el) => isText(el) || isChart(el) || isTable(el)
  const isTable = (el) => el.tagName === 'TABLE'
  /** Det, der hører sammen indeni, vælges som én ting. */
  const isUnit = (el) => isMedia(el) || isTable(el)
  const hasText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
  /** En almindelig liste er én tekst. Punkter med egen animation, gruppe eller baggrund er stadig hver for sig. */
  const isPoint = (el) => el.tagName === 'LI' && !['step', 'enter', 'loop', 'group', 'locked', 'code', 'comments', 'link'].some((n) => el.hasAttribute(`data-${n}`)) && css(el).display === 'list-item'
    && hex(css(el).backgroundColor) === '' && css(el).position === 'static' && [...el.children].every((c) => (/^(UL|OL)$/.test(c.tagName) ? isList(c) : css(c).display.startsWith('inline') || c.tagName === 'BR'))
  const isList = (el) => /^(UL|OL)$/.test(el.tagName) && el.children.length > 0 && [...el.children].every(isPoint)
  const listAround = (el) => {
    let found = null
    for (let at = el?.closest('ul, ol'); at && inside(at); at = at.parentElement?.closest('ul, ol')) if (isList(at)) found = at
    return found
  }
  const isText = (el) => el instanceof HTMLElement && !isMedia(el) && (hasText(el) || isList(el) || (TEXT_TAGS.includes(el.tagName) && !el.children.length))
  /** Helt låst: kan hverken flyttes eller ændres. */
  const isLocked = (el) => !!el.closest('[data-locked]:not([data-locked="position"])')
  /** Står fast. Er det kun positionen, der er låst, kan indholdet stadig rettes. */
  const isFixed = (el) => !!el.closest('[data-locked]')
  const kind = (el) => (isCode(el) ? 'code' : isPrototype(el) ? 'prototype' : isChart(el) ? 'chart' : isTable(el) ? 'table' : el.tagName === 'svg' ? 'svg' : isCrop(el) || /^(IMG|PICTURE)$/.test(el.tagName) ? 'image' : el.tagName === 'VIDEO' ? 'video' : el.tagName === 'AUDIO' ? 'audio' : isText(el) ? 'text' : 'box')

  function html() {
    const box = document.createElement('div')
    for (const node of cleaned()) box.append(node)
    return box.innerHTML.trim()
  }
  /** Kopier af indholdet uden appens midlertidige spor, med samme opbygning som det, der vises. */
  function cleaned() {
    return sfNodes().map((node) => {
      const copy = node.cloneNode(true)
      if (copy.nodeType !== 1) return copy
      for (const el of [copy, ...copy.querySelectorAll('*')]) {
        const added = el.getAttribute('data-sf-cls')
        if (added) el.classList.remove(...added.split(' '))
        if (added && !el.classList.length) el.removeAttribute('class')
        TEMPORARY.forEach((a) => el.removeAttribute(a))
      }
      return copy
    })
  }

  const signature = (node) => (node.nodeType === 1 ? node.outerHTML : node.nodeType + (node.data ?? ''))
  /**
   * Ændrer kun det, der er anderledes. Så bliver markøren stående, hvor du skriver,
   * og det valgte forbliver valgt, selv om andre retter imens.
   */
  function morph(parentNode, shown, clean, wanted, end) {
    const pairs = align(clean.map(signature), wanted.map(signature), (i, j) =>
      clean[i].nodeType === wanted[j].nodeType && clean[i].nodeName === wanted[j].nodeName)
    for (const [i, j] of pairs) {
      if (j < 0) shown[i].remove()
      else if (i < 0) {
        const later = pairs.find(([a, b]) => b > j && a >= 0)
        parentNode.insertBefore(document.importNode(wanted[j], true), later ? shown[later[0]] : end)
      } else if (signature(clean[i]) !== signature(wanted[j])) {
        const [node, before, after] = [shown[i], clean[i], wanted[j]]
        if (node.nodeType !== 1) {
          const { at, remove, insert } = textChange(node.data, after.data)
          node.replaceData(at, remove, insert)
          continue
        }
        for (const { name } of [...before.attributes]) if (!after.hasAttribute(name)) node.removeAttribute(name)
        for (const { name, value } of after.attributes) if (before.getAttribute(name) !== value) node.setAttribute(name, value)
        const extra = node.getAttribute('data-sf-cls')
        if (extra) node.classList.add(...extra.split(' '))
        morph(node, [...node.childNodes], [...before.childNodes], [...after.childNodes], null)
      }
    }
  }

  function load(m) {
    // Har du ændret noget, som ikke er nået frem, er denne udgave forældet. Der kommer en ny.
    if (m.rev !== undefined && m.seen < seq) return
    if (gesture || composing) {
      postponed = m
      return
    }
    if (m.rev !== undefined) {
      rev = m.rev
      send('loaded', { rev })
    }
    if (m.html === lastHtml) return
    const template = document.createElement('template')
    template.innerHTML = m.html
    const old = sfNodes()
    const end = [...commentNodes()].find((n) => n.data === 'sf-end')
    morph(end.parentNode, old, cleaned(), [...template.content.childNodes], end)
    sfReveal(roots())
    lastHtml = html()
    if (editing && !editing.isConnected) {
      editing = null
      range = null
    }
    refresh()
  }
  function loadPostponed() {
    const m = postponed
    postponed = null
    if (m) load(m)
  }
  function* commentNodes() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT)
    while (walker.nextNode()) yield walker.currentNode
  }

  /** Viser de andre dit træk, mens det sker. */
  let shownAt = 0
  function changedLive() {
    if (!live || performance.now() - shownAt < 60) return
    shownAt = performance.now()
    const next = html()
    if (next === lastHtml) return
    lastHtml = next
    send('change', { html: next, key: 'drag', rev, seq: ++seq, gesture: gestureId })
  }
  function changed(key = '') {
    const next = html()
    if (next !== lastHtml) {
      lastHtml = next
      send('change', { html: next, key, rev, seq: ++seq, gesture: gestureId })
    }
    refresh()
  }

  function pathOf(el) {
    const path = []
    const top = roots()
    while (el && !top.includes(el)) {
      path.unshift([...el.parentElement.children].indexOf(el))
      el = el.parentElement
    }
    return [top.indexOf(el), ...path].join('.')
  }
  function byPath(path) {
    const [first, ...rest] = path.split('.').map(Number)
    return rest.reduce((el, i) => el?.children[i], roots()[first]) ?? null
  }

  // ---------- Geometri. Alt er i slidens egne 1920 × 1080 ----------

  function ownAngle(el) {
    const style = css(el)
    let angle = style.rotate && style.rotate !== 'none' ? px(style.rotate) : 0
    const m = style.transform.match(/^matrix\((.+)\)$/)
    if (m) {
      const [a, b] = m[1].split(',').map(Number)
      angle += (Math.atan2(b, a) * 180) / Math.PI
    }
    return angle
  }
  const outerAngle = (el) => {
    let sum = 0
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) sum += ownAngle(p)
    return sum
  }
  function turn(x, y, degrees) {
    const r = (degrees * Math.PI) / 180
    return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)]
  }
  function box(el) {
    const r = el.getBoundingClientRect()
    const isHtml = el instanceof HTMLElement
    const inline = isHtml && css(el).display === 'inline'
    const w = isHtml && !inline ? el.offsetWidth : inline ? r.width : px(css(el).width) || r.width
    const h = isHtml && !inline ? el.offsetHeight : inline ? r.height : px(css(el).height) || r.height
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w, h, angle: ownAngle(el) + outerAngle(el) }
  }
  function union(elements) {
    const rects = elements.map((el) => el.getBoundingClientRect())
    const left = Math.min(...rects.map((r) => r.left))
    const top = Math.min(...rects.map((r) => r.top))
    const right = Math.max(...rects.map((r) => r.right))
    const bottom = Math.max(...rects.map((r) => r.bottom))
    return { left, top, right, bottom, width: right - left, height: bottom - top }
  }

  /** Flytter midten til et punkt ved at måle og rette, så det virker i ethvert layout. */
  function centerAt(el, cx, cy) {
    for (let i = 0; i < 2; i++) {
      const now = box(el)
      const [dx, dy] = turn(cx - now.cx, cy - now.cy, -outerAngle(el))
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return
      el.style.left = `${round(px(css(el).left) + dx)}px`
      el.style.top = `${round(px(css(el).top) + dy)}px`
    }
  }

  /** Løsner elementet uden at flytte det. I et layout beholder det sin plads, så resten ikke hopper. */
  function free(el) {
    const before = box(el)
    const { position } = css(el)
    if (position === 'absolute' || position === 'fixed') {
      if (!el.style.width) setWidth(el, before.w)
      if (!el.style.height && !isFlowing(el)) setHeight(el, before.h)
    } else if (position !== 'relative') {
      el.style.position = 'relative'
    }
    const now = css(el)
    const [left, top] = [px(now.left), px(now.top)]
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' })
    centerAt(el, before.cx, before.cy)
    return before
  }
  function setWidth(el, w) {
    el.style.boxSizing = 'border-box'
    if (css(el).display === 'inline') el.style.display = 'inline-block'
    el.style.maxWidth = 'none'
    el.style.width = `${round(w)}px`
  }
  function setHeight(el, h) {
    el.style.boxSizing = 'border-box'
    if (css(el).display === 'inline') el.style.display = 'inline-block'
    el.style.maxHeight = 'none'
    el.style.height = `${round(h)}px`
  }

  /** Forbereder en størrelsesændring. Naboerne holdes i ro ved at udligne forskellen med margin. */
  function sizer(el) {
    const start = free(el)
    const style = css(el)
    const flow = style.position === 'relative'
    const margins = [px(style.marginRight), px(style.marginBottom)]
    const text = isFlowing(el)
    const zoom = isCode(el) ? Number(el.getAttribute('data-code-scale')) || 1 : 0
    const fonts = isChart(el) || el instanceof SVGElement ? [[el, px(css(el).fontSize), px(css(el).lineHeight)]] : [el, ...el.querySelectorAll('*')].map((e) => [e, px(css(e).fontSize), px(css(e).lineHeight)])
    if (flow) el.style.flexShrink = '0'
    /** sx/sy: hvilken side der trækkes i. Modsatte side bliver stående. */
    return (w, h, sx, sy, fontScale = 1) => {
      if (zoom && fontScale !== 1) el.setAttribute('data-code-scale', String(Math.round(zoom * fontScale * 1000) / 1000))
      else if (fontScale !== 1) {
        for (const [e, size, line] of fonts) {
          if (e === el || size !== px(css(e.parentElement).fontSize) / fontScale) e.style.fontSize = `${round(size * fontScale)}px`
          if (e === el && line) e.style.lineHeight = String(Math.round((line / size) * 1000) / 1000)
        }
      }
      if (w !== null) setWidth(el, Math.max(4, w))
      if (h !== null) setHeight(el, Math.max(2, h))
      const now = box(el)
      if (flow) {
        el.style.marginRight = `${round(margins[0] + start.w - now.w)}px`
        el.style.marginBottom = `${round(margins[1] + start.h - now.h)}px`
      }
      const down = sy || (text ? 1 : 0)
      const [dx, dy] = turn(((now.w - start.w) * sx) / 2, ((now.h - start.h) * down) / 2, start.angle)
      centerAt(el, start.cx + dx, start.cy + dy)
    }
  }

  const topmost = (list) => list.filter((el) => !list.some((other) => other !== el && other.contains(el)))
  const movable = () => topmost(selected).filter((el) => !isFixed(el))

  // ---------- Overlæg i shadow DOM, så slidens CSS ikke rammer det ----------

  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `<style>
    div{position:absolute;box-sizing:border-box}
    .box{border:calc(2px/var(--s)) solid #1a8f6d}
    .box.locked{border-style:dashed;border-color:#8a8f8c}
    .open{border:calc(1.5px/var(--s)) dashed #1a8f6d99}
    .lock{right:calc(-2px/var(--s));top:calc(-2px/var(--s));width:calc(22px/var(--s));height:calc(22px/var(--s));padding:calc(4px/var(--s));background:#8a8f8c}
    .lock svg{display:block;width:100%;height:100%}
    .hover{border:calc(1.5px/var(--s)) solid #1a8f6d99}
    .marquee{border:calc(1px/var(--s)) solid #1a8f6d;background:#1a8f6d22}
    .guide{background:#e0357a}
    .wrong{overflow:visible}
    .wrong svg{display:block;overflow:visible}
    .margin{border:calc(1.5px/var(--s)) dashed #d6457e99}
    .margin.hit{border:calc(2.5px/var(--s)) solid #d6457e}
    .step.auto{background:#b4762a}
    .step.coded{transform:none;left:0;top:auto;bottom:calc(-24px/var(--s));background:#3c5a99}
    .step.broken{transform:none;left:auto;right:0;top:0;background:#c0392b;white-space:nowrap}
    .handle{pointer-events:auto;touch-action:none;width:calc(11px/var(--s));height:calc(11px/var(--s));margin:calc(-5.5px/var(--s));background:#fff;border:calc(1.5px/var(--s)) solid #1a8f6d;border-radius:calc(2px/var(--s))}
    .handle::after{content:'';position:absolute;inset:calc(-6px/var(--s))}
    .rotate{border-radius:50%;cursor:grab}
    .ghost img{position:absolute;max-width:none;opacity:.38}
    .cut{border:calc(2px/var(--s)) solid #fff;outline:calc(1.5px/var(--s)) solid #14181a}
    .cut .handle{background:#14181a;border-color:#fff}
    .peer{border:calc(2px/var(--s)) solid var(--c)}
    .name{left:calc(-2px/var(--s));bottom:100%;padding:0 calc(5px/var(--s));background:var(--c);color:#fff;font:600 calc(11px/var(--s))/1.5 system-ui,sans-serif;white-space:nowrap}
    .step{transform:translateX(calc(-100% - 5px/var(--s)));left:calc(-2px/var(--s));top:calc(-2px/var(--s));min-width:calc(20px/var(--s));height:calc(20px/var(--s));padding:0 calc(5px/var(--s));display:grid;place-items:center;background:#1a8f6d;color:#fff;font:700 calc(12px/var(--s))/1 system-ui,sans-serif}
    .pin{pointer-events:auto;cursor:pointer;left:calc(100% + 16px/var(--s));top:0;width:calc(24px/var(--s));height:calc(24px/var(--s));margin:calc(-12px/var(--s));display:grid;place-items:center;border:calc(2px/var(--s)) solid #fff;border-radius:50% 50% 50% 0;background:#b4532a;color:#fff;font:700 calc(12px/var(--s))/1 system-ui,sans-serif}
    .cursor{width:0;height:0;transition:left .09s linear,top .09s linear}
    .cursor svg{position:absolute;width:calc(18px/var(--s));height:calc(18px/var(--s));overflow:visible}
    .cursor .name{left:calc(13px/var(--s));top:calc(15px/var(--s));bottom:auto}
  </style><div class="layer"></div><div class="cursors"></div>`
  const layer = shadow.querySelector('.layer')
  const ref = document.createElement('div')
  ref.style.cssText = 'position:absolute;visibility:hidden'
  shadow.append(ref)
  let hover = null
  let guides = []
  let marquee = null

  const shape = (name, left, top, width, height, angle = 0) => {
    const div = document.createElement('div')
    div.className = name
    div.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px;transform:rotate(${angle}deg)`
    layer.append(div)
    return div
  }

  /** Hele billedet skygget og rammen, som bestemmer, hvad der bliver vist. */
  function drawCrop() {
    const b = box(cropping)
    const r = cropRect(cropping)
    const holder = shape('ghost', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle)
    ghost ??= new Image()
    const src = cropping.firstElementChild.currentSrc || cropping.firstElementChild.src
    if (ghost.src !== src) ghost.src = src
    ghost.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`
    holder.append(ghost)
    const frame = shape('cut', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle)
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]]) handle(frame, sx, sy, b.angle, (e) => startCut(e, cropping, sx, sy))
  }

  function draw() {
    host.style.setProperty('--s', String(scale))
    layer.textContent = ''
    const room = area()
    if (room) shape(atEdge ? 'margin hit' : 'margin', room.left, room.top, room.right - room.left, room.bottom - room.top)
    drawWrong()
    drawPeers()
    drawSteps()
    drawAuto()
    drawPins()
    drawBroken()
    drawCoded()
    for (const at of opened) {
      const list = typeof at === 'string' ? members(at) : [at]
      if (!list.length) continue
      const u = union(list)
      shape('open', u.left - 6 / scale, u.top - 6 / scale, u.width + 12 / scale, u.height + 12 / scale)
    }
    if (hover?.isConnected && !gesture) for (const el of whole(hover)) {
      if (selected.includes(el)) continue
      const b = box(el)
      shape('hover', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle)
    }
    if (cropping) return drawCrop()
    for (const el of selected) {
      const b = box(el)
      const frame = shape(isFixed(el) ? 'box locked' : 'box', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle)
      if (isFixed(el)) {
        const badge = document.createElement('div')
        badge.className = 'lock'
        badge.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
        frame.append(badge)
      }
      if (selected.length === 1 && !isFixed(el) && !editing) addHandles(frame, el, b)
      if (isTable(el) && cell?.isConnected && el.contains(cell) && !editing) {
        const c = cell.getBoundingClientRect()
        shape('hover', c.left, c.top, c.width, c.height)
      }
    }
    if (selected.length > 1 && movable().length === selected.length) {
      const u = union(selected)
      const frame = shape('box', u.left, u.top, u.width, u.height)
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) handle(frame, sx, sy, 0, (e) => startScaleAll(e, u, sx, sy))
    }
    for (const g of guides) shape('guide', ...(g.x !== undefined ? [g.x, 0, 1 / scale, H] : [0, g.y, W, 1 / scale]))
    if (marquee) shape('marquee', marquee.left, marquee.top, marquee.right - marquee.left, marquee.bottom - marquee.top)
  }

  function handle(frame, sx, sy, angle, start) {
    const div = document.createElement('div')
    div.className = 'handle'
    div.style.left = `${(sx + 1) * 50}%`
    div.style.top = `${(sy + 1) * 50}%`
    const direction = (Math.atan2(sy, sx) * 180) / Math.PI + angle
    div.style.cursor = ['ew', 'nwse', 'ns', 'nesw'][((Math.round(direction / 45) % 4) + 4) % 4] + '-resize'
    div.addEventListener('pointerdown', start)
    frame.append(div)
    return div
  }
  function addHandles(frame, el, b) {
    const sides = isFlowing(el) ? [[1, 0], [-1, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1]]
    const roomy = Math.min(b.w, b.h) * scale > 34
    const wide = b.w * scale > 34
    const flat = b.h < 14
    for (const [sx, sy] of flat ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1]]) handle(frame, sx, sy, b.angle, (e) => startResize(e, el, sx, sy))
    for (const [sx, sy] of sides) if (roomy || flat ? sx || !flat : sx ? b.h * scale > 34 : wide) handle(frame, sx, sy, b.angle, (e) => (isCrop(el) ? startCut : startResize)(e, el, sx, sy))
    const knob = handle(frame, 0, -1, b.angle, (e) => startRotate(e, el))
    knob.classList.add('rotate')
    knob.style.cursor = 'grab'
    // Lægges under elementet, når der ikke er plads over det.
    if (b.cy - b.h / 2 < 40 / scale) knob.style.top = `calc(100% + ${24 / scale}px)`
    else knob.style.top = `${-24 / scale}px`
  }

  // ---------- Stavekontrol ----------

  let spelling = true
  /** Ord, appen har svaret på. Sand betyder, at det er stavet forkert. */
  const verdicts = new Map()
  const asked = new Set()
  /** Steder på slidet med en stavefejl. Range følger selv med, når noget flytter sig. */
  let wrong = []
  let wroteAt = 0
  let spellTimer = 0
  function spellSoon(wait = 200) {
    clearTimeout(spellTimer)
    spellTimer = setTimeout(checkSpelling, wait)
  }
  /** Teksten samlet, som den læses. Et ord må gerne være delt af fed skrift eller en farve. */
  function* writings() {
    const skip = 'script,style,svg,code,pre,textarea,video,audio,[data-chart],[data-code-box],[data-prototype],[data-sf-cls~="notes"],aside.notes'
    let block = null
    let nodes = []
    let text = ''
    for (const root of sfNodes()) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n.nodeType === 1 && n.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
      if (root.nodeType === 1 && root.matches(skip)) continue
      for (let n = root; n; n = walker.nextNode()) {
        if (n.nodeType === 1) {
          if (n.tagName === 'BR') text += ' '
          continue
        }
        if (n.nodeType !== 3 || !n.parentElement) continue
        let owner = n.parentElement
        while (css(owner).display === 'inline' && owner.parentElement) owner = owner.parentElement
        if (owner !== block) {
          if (nodes.length) yield { nodes, text }
          block = owner
          nodes = []
          text = ''
        }
        nodes.push({ node: n, at: text.length })
        text += n.data
      }
    }
    if (nodes.length) yield { nodes, text }
  }
  function checkSpelling() {
    clearTimeout(spellTimer)
    wrong = []
    if (!spelling) return draw()
    const ask = []
    const caret = getSelection()
    const writing = editing && performance.now() - wroteAt < 1200 && caret.isCollapsed ? caret : null
    for (const { nodes, text } of writings()) {
      const place = (at, end) => {
        const i = nodes.filter((n) => (end ? n.at < at : n.at <= at)).length - 1
        return [nodes[i].node, Math.min(at - nodes[i].at, nodes[i].node.length)]
      }
      for (const { at, word } of spellWords(text)) {
        if (!verdicts.has(word)) {
          if (!asked.has(word)) ask.push(word)
          asked.add(word)
          continue
        }
        if (!verdicts.get(word)) continue
        const spot = document.createRange()
        spot.setStart(...place(at, false))
        spot.setEnd(...place(at + word.length, true))
        // Ordet er måske ikke skrevet færdigt.
        if (writing && spot.isPointInRange(writing.focusNode, writing.focusOffset)) spellSoon(1250)
        else wrong.push({ word, spot })
      }
    }
    if (ask.length) send('spell', { words: ask })
    draw()
  }
  /** Linjerne under et ord. Er teksten drejet, bliver de drejet med. */
  function wrongLines({ spot }) {
    const el = spot.startContainer.parentElement
    if (!el?.isConnected || spot.collapsed) return []
    const angle = ownAngle(el) + outerAngle(el)
    const [cos, sin] = [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))]
    return [...spot.getClientRects()].filter((r) => r.width > 1 && r.height > 1).map((r) => {
      let [w, h] = [r.width, r.height]
      if (sin > 0.01) {
        h = Math.min(h, px(css(el).fontSize) * 1.2)
        w = cos > sin ? (r.width - h * sin) / cos : (r.height - h * cos) / sin
      }
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: Math.max(0, w), h, angle }
    })
  }
  function drawWrong() {
    if (previews.length || cropping) return
    const step = 3 / scale
    for (const one of wrong.slice(0, 300)) for (const { cx, cy, w, h, angle } of wrongLines(one)) {
      const line = shape('wrong', cx - w / 2, cy - h / 2, w, h, angle)
      let path = `M0 ${step / 2}`
      for (let x = 0, up = true; x < w; x += step, up = !up) path += `q${step / 2} ${up ? -step : step} ${step} 0`
      line.innerHTML = `<svg width="${w}" height="${step}" style="margin-top:${h * 0.92}px"><path d="${path}" fill="none" stroke="#e5322d" stroke-width="${1.5 / scale}"/></svg>`
    }
  }
  const wrongAt = (e) => wrong.find(({ spot }) => (e.target.contains(spot.startContainer) || spot.startContainer.parentElement?.contains(e.target)) && [...spot.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom))
  /** Stavefejlen, menuen er åbnet på. */
  let fixing = null
  function fixWord(to) {
    const { word, spot } = fixing ?? {}
    fixing = null
    if (!spot || String(spot) !== word || isLocked(spot.startContainer.parentElement)) return
    const { startContainer: node, startOffset: at } = spot
    if (node === spot.endContainer) node.replaceData(at, word.length, to)
    else {
      spot.deleteContents()
      node.insertData(at, to)
    }
    if (editing?.contains(node)) getSelection().collapse(node, at + to.length)
    changed()
  }

  // ---------- Margener ----------

  /** Så langt fra kanten skal indholdet blive. */
  let margin = null
  let atEdge = false
  const area = () => (margin ? { left: margin.x, top: margin.y, right: W - margin.x, bottom: H - margin.y } : null)
  /**
   * Hvor meget en boks skal rykkes for at blive inden for margenen. Det, der er større end pladsen, fx en baggrund, er frit.
   * Lå boksen udenfor i forvejen (`from`), må den blive, men ikke komme længere ud.
   */
  function inward(r, from = null) {
    const room = area()
    if (!room) return [0, 0]
    const axis = (lo, hi, min, max, fromLo, fromHi) => {
      if (hi - lo > max - min + 1) return 0
      const [least, most] = from ? [Math.min(min, fromLo), Math.max(max, fromHi)] : [min, max]
      return lo < least ? least - lo : hi > most ? most - hi : 0
    }
    return [axis(r.left, r.right, room.left, room.right, from?.left, from?.right), axis(r.top, r.bottom, room.top, room.bottom, from?.top, from?.bottom)]
  }
  function keepIn(el, from = null) {
    const [dx, dy] = inward(el.getBoundingClientRect(), from)
    if (!dx && !dy) return false
    const b = box(el)
    centerAt(el, b.cx + dx, b.cy + dy)
    return true
  }
  /** Hvor bred og høj en boks må blive, når den trækkes i siden sx, sy. */
  function roomFor(r, sx, sy) {
    const room = area()
    if (!room) return [Infinity, Infinity]
    return [
      sx > 0 ? Math.max(room.right, r.right) - r.left : sx < 0 ? r.right - Math.min(room.left, r.left) : Infinity,
      sy > 0 ? Math.max(room.bottom, r.bottom) - r.top : sy < 0 ? r.bottom - Math.min(room.top, r.top) : Infinity,
    ]
  }
  /** Flader, der går helt ud til kanten, er lavet sådan med vilje. */
  const flush = (r) => [r.left, r.top, r.right - W, r.bottom - H].some((d) => Math.abs(d) < 2)
  const outside = () => (margin ? tops().filter((el) => {
    if (isFixed(el)) return false
    const r = el.getBoundingClientRect()
    return !flush(r) && inward(r).some((d) => Math.abs(d) > 1)
  }) : [])

  // ---------- Animation ----------

  let previews = []
  let previewTimer = 0
  function stopPreview() {
    clearTimeout(previewTimer)
    previews.forEach((a) => a.cancel())
    previews = []
  }
  /** Viser det valgte eller hele slidet, som det kommer til at se ud. */
  function preview(all) {
    stopPreview()
    let end = 0
    const start = (el, motion, at) => {
      previews.push(...sfPlayAll(el, motion, at))
      end = Math.max(end, at + motion.wait + motion.time + (motion.loop ? 2.6 : 0))
    }
    if (!all) {
      for (const el of topmost(selected)) {
        const motion = sfMotion(el)
        const parts = el.hasAttribute('data-parts') ? sfParts(el) : []
        if (parts.length > 1) parts.forEach((part, i) => part.forEach((e) => start(e, { ...motion, loop: '' }, i * 0.3)))
        else start(el, motion, 0)
      }
    } else {
      for (const el of sfAuto(document.body).filter(inside)) start(el, sfMotion(el), 0)
      let at = sfAuto(document.body).length ? end + 0.3 : 0.2
      for (const step of sfSteps(document.body)) {
        let longest = 0
        for (const { el, of, effect } of step) {
          const motion = sfMotion(of, effect)
          // Skjult, til det bliver dets tur.
          previews.push(el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: (at + motion.wait) * 1000 }))
          start(el, motion, at)
          longest = Math.max(longest, motion.wait + motion.time)
        }
        at += longest + 0.35
      }
    }
    previewTimer = setTimeout(() => { stopPreview(); draw() }, end * 1000 + 200)
  }
  function motions() {
    const steps = usedSteps()
    const clicks = sfSteps(document.body)
    return [...document.querySelectorAll('[data-enter], [data-step], [data-loop]')].filter(inside).slice(0, 60)
      .map((el) => ({ path: pathOf(el), name: describe(el), step: steps.indexOf(stepOf(el)) + 1, clicks: clicksOf(el, clicks), ...sfMotion(el) }))
      .sort((a, b) => a.step - b.step)
  }

  // ---------- Vis ved klik ----------

  /** "2" eller "1–3", når delene kommer én ad gangen. */
  function clicksOf(el, steps) {
    const own = steps.flatMap((step, i) => (step.some((s) => s.of === el) ? [i + 1] : []))
    return own.length > 1 ? `${own[0]}–${own.at(-1)}` : String(own[0] ?? '')
  }
  /** Klikkets nummer på hvert element, så rækkefølgen kan ses, mens du redigerer. */
  function drawSteps() {
    const steps = sfSteps(document.body)
    for (const el of document.querySelectorAll('[data-step]')) {
      if (!inside(el)) continue
      const label = clicksOf(el, steps)
      if (!label) continue
      const b = box(el)
      const tag = document.createElement('div')
      tag.className = 'step'
      tag.textContent = label
      // Helt ude ved kanten er der ikke plads ved siden af
      if (b.cx - b.w / 2 < 90) tag.style.transform = 'none'
      shape('', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle).append(tag)
    }
  }
  /** Det, der bevæger sig af sig selv, når slidet vises. */
  function drawAuto() {
    for (const el of sfAuto(document.body)) {
      if (!inside(el)) continue
      const b = box(el)
      const tag = document.createElement('div')
      tag.className = 'step auto'
      tag.textContent = '▸'
      if (b.cx - b.w / 2 < 90) tag.style.transform = 'none'
      shape('', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle).append(tag)
    }
  }
  const stepOf = (el) => Number(el.getAttribute('data-step')) || 0
  const allStepped = () => [...document.querySelectorAll('[data-step]')].filter(inside)
  const usedSteps = () => [...new Set(allStepped().map(stepOf))].sort((a, b) => a - b)
  function renumber() {
    const order = usedSteps()
    for (const el of allStepped()) el.setAttribute('data-step', String(order.indexOf(stepOf(el)) + 1))
  }
  function setStep(m) {
    const list = topmost(selected).filter((el) => !isLocked(el))
    if (!list.length) return
    if (m.step === null) for (const el of list) {
      if (!el.hasAttribute('data-enter')) el.setAttribute('data-enter', 'fade')
      el.removeAttribute('data-step')
    }
    if (m.step === 'new') list.forEach((el) => el.setAttribute('data-step', '9999'))
    if (m.step === 'each') list.forEach((el, i) => el.setAttribute('data-step', String(9000 + i)))
    if (typeof m.step === 'number') list.forEach((el) => el.setAttribute('data-step', String(m.step)))
    // Et halvt nummer lægger sig mellem to andre og bliver til et helt nedenfor.
    if (m.move) list.forEach((el) => el.setAttribute('data-step', String(stepOf(el) + 1.5 * m.move)))
    if (m.effect) for (const el of list) {
      el.setAttribute('data-enter', m.effect)
      if (!['fly', 'slide', 'wipe'].includes(m.effect) || !el.getAttribute('data-from')) el.removeAttribute('data-from')
      if (m.effect === 'none') {
        for (const a of ['data-from', 'data-time', 'data-wait']) el.removeAttribute(a)
        if (!el.hasAttribute('data-step')) for (const a of ['data-enter', 'data-parts']) el.removeAttribute(a)
      }
    }
    for (const name of ['from', 'time', 'wait', 'loop']) if (m[name] !== undefined) {
      for (const el of list) {
        // Det gamle navn for "glid ind fra bunden".
        if (name === 'from' && el.getAttribute('data-enter') === 'up') el.setAttribute('data-enter', 'slide')
        m[name] === '' || (name === 'wait' && !m[name]) ? el.removeAttribute(`data-${name}`) : el.setAttribute(`data-${name}`, String(m[name]))
      }
    }
    if (m.parts !== undefined) list.forEach((el) => el.toggleAttribute('data-parts', m.parts))
    renumber()
    changed()
    if (m.effect || m.from || m.time !== undefined || m.loop) preview(false)
  }

  // ---------- Kode ----------

  /** Koden til slidet, som appen sender. Den ligger ikke i HTML'en. */
  let codes = {}
  let codeLook = { vars: '', run: false }
  const hosts = new WeakMap()
  const hasCode = (el) => { const c = codes[el.getAttribute('data-code')]; return !!c && !!(c.css.trim() || c.js.trim() || isCode(el)) }
  const broken = new Map()
  let codeTimer = 0
  /** Hvert kodeelement har sin egen isolerede side. Den tager ikke imod klik, så elementet kan trækkes. */
  function runCodes() {
    for (const el of document.querySelectorAll('[data-code-box]')) {
      const id = el.getAttribute('data-code')
      const code = codes[id]
      if (!inside(el) || !code) continue
      const root = sfCodeRoot(el)
      let host = hosts.get(el)
      if (!host?.frame.isConnected) {
        const frame = sfCodeFrame(el, 'allow-scripts')
        frame.inert = true
        frame.tabIndex = -1
        frame.style.pointerEvents = 'none'
        frame.src = `${location.pathname}?v=1&code`
        host = { frame, sent: '', ready: false, id }
        hosts.set(el, host)
        root.append(frame)
      }
      host.id = id
      sfCodeSize(el, host.frame)
      const next = JSON.stringify([code, codeLook])
      if (host.ready && host.sent !== next) {
        host.sent = next
        if (broken.delete(id)) sendErrors()
        host.frame.contentWindow.postMessage({ offstage: 'code-run', code, ...codeLook }, '*')
      }
    }
  }
  const sendErrors = () => send('codeErrors', { errors: Object.fromEntries(broken) })
  const hostOf = (source) => [...document.querySelectorAll('[data-code-box]')].map((el) => hosts.get(el)).find((h) => h?.frame.contentWindow === source)
  addEventListener('message', (e) => {
    if (e.data?.offstage !== 'code') return
    const host = hostOf(e.source)
    if (!host) return
    if (e.data.type === 'host') {
      host.ready = true
      host.sent = ''
      runCodes()
    } else if (e.data.type === 'error' && !broken.has(host.id)) {
      broken.set(host.id, { message: String(e.data.message), line: Number(e.data.line) || 0 })
      sendErrors()
      draw()
    }
  })
  /** Mens der bliver skrevet, ventes der på en pause, før koden starter forfra. */
  function setCodes(m) {
    codes = m.codes
    codeLook = { vars: m.vars, run: m.run }
    clearTimeout(codeTimer)
    codeTimer = setTimeout(runCodes, m.first ? 0 : 450)
    draw()
  }
  /** Viser, hvilke almindelige elementer der har kode. */
  function drawCoded() {
    for (const el of document.querySelectorAll('[data-code]:not([data-code-box])')) {
      if (!inside(el) || !hasCode(el)) continue
      const b = box(el)
      const tag = document.createElement('div')
      tag.className = 'step coded'
      tag.textContent = '</>'
      shape('', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle).append(tag)
    }
  }
  /** Koden på det valgte element. Venter den på et klik i præsentationen, får elementet et nummer i rækken. */
  function giveCode(m) {
    const el = byPath(m.path)
    if (!el) return
    if (m.id) el.setAttribute('data-code', m.id)
    else el.removeAttribute('data-code')
    const waits = m.id && m.start === 'next'
    if (waits && !el.hasAttribute('data-step')) {
      if (sfMotion(el).effect === 'none') el.setAttribute('data-enter', 'code')
      el.setAttribute('data-step', '9999')
    } else if (!waits && el.getAttribute('data-enter') === 'code') {
      el.removeAttribute('data-enter')
      el.removeAttribute('data-step')
    }
    renumber()
    changed('copy')
  }
  /** Fejl kan kun ses her i editoren. */
  function drawBroken() {
    for (const el of broken.size ? document.querySelectorAll('[data-code]') : []) {
      if (!inside(el) || !broken.has(el.getAttribute('data-code'))) continue
      const b = box(el)
      const tag = document.createElement('div')
      tag.className = 'step broken'
      tag.textContent = 'Fejl i koden'
      shape('', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle).append(tag)
    }
  }

  // ---------- Kommentarer ----------

  let threads = []
  const pinsOf = (el) => (el.getAttribute('data-comments') ?? '').split(' ').filter(Boolean)
  function drawPins() {
    for (const el of threads.length ? document.querySelectorAll('[data-comments]') : []) {
      if (!inside(el)) continue
      const b = box(el)
      pinsOf(el).flatMap((id) => threads.find((t) => t.id === id) ?? []).forEach((thread, i) => {
        const pin = document.createElement('div')
        pin.className = 'pin'
        pin.textContent = thread.number
        pin.style.top = `${(i * 28) / scale}px`
        pin.addEventListener('pointerdown', (e) => {
          e.stopPropagation()
          e.preventDefault()
          send('thread', { id: thread.id })
        })
        shape('', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle).append(pin)
      })
    }
  }

  // ---------- De andre ----------

  const cursors = new Map()
  const cursorLayer = shadow.querySelector('.cursors')
  function drawPeers() {
    for (const peer of peers) {
      for (const path of peer.paths ?? []) {
        const el = byPath(path)
        if (!el) continue
        const b = box(el)
        const frame = shape('peer', b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, b.angle)
        frame.style.setProperty('--c', peer.color)
        nameTag(frame, peer)
      }
    }
    for (const [id, div] of cursors) if (!peers.some((p) => p.id === id && p.x !== undefined)) {
      div.remove()
      cursors.delete(id)
    }
    for (const peer of peers) {
      if (peer.x === undefined) continue
      let div = cursors.get(peer.id)
      if (!div) {
        div = document.createElement('div')
        div.className = 'cursor'
        div.innerHTML = '<svg viewBox="0 0 18 18"><path d="M1 1l5.5 15 2.6-6.4L15.5 7z" fill="var(--c)" stroke="#fff" stroke-width="1.5"/></svg>'
        nameTag(div, peer)
        cursorLayer.append(div)
        cursors.set(peer.id, div)
      }
      div.style.setProperty('--c', peer.color)
      div.style.left = `${peer.x}px`
      div.style.top = `${peer.y}px`
    }
  }
  function nameTag(parentEl, peer) {
    const tag = document.createElement('div')
    tag.className = 'name'
    tag.textContent = peer.name
    parentEl.append(tag)
  }
  let cursorAt = 0
  function sendCursor(e) {
    if (!live || (e && performance.now() - cursorAt < 45)) return
    cursorAt = performance.now()
    send('cursor', e ? { x: Math.round(e.clientX), y: Math.round(e.clientY) } : {})
  }

  // ---------- Vælg ----------

  /** Store tomme flader er baggrund. Ellers ville hvert klik ramme den yderste div. */
  function isBackdrop(el) {
    if (isMedia(el) || hasText(el)) return false
    const r = el.getBoundingClientRect()
    return r.width >= W * 0.95 && r.height >= H * 0.95
  }
  /** En boks, der kun styrer layout og ikke kan ses. Den kan stadig vælges under Lag eller med Esc. */
  function isInvisible(el) {
    if (isUnit(el) || isText(el)) return false
    const s = css(el)
    if (/linear-gradient/.test(s.backgroundImage)) return false
    const sides = ['Top', 'Right', 'Bottom', 'Left']
    return hex(s.backgroundColor) === '' && s.backgroundImage === 'none' && s.boxShadow === 'none' && !sides.some((side) => px(s[`border${side}Width`]))
      && !['::before', '::after'].some((p) => !['', 'none', 'normal'].includes(getComputedStyle(el, p).content))
  }
  function pick(target) {
    let el = target instanceof Element ? target : target?.parentElement
    if (!el || !inside(el)) return null
    el = el.closest('[data-prototype], [data-chart], [data-code-box], [data-crop]') ?? el.closest('table') ?? el.closest('svg')?.parentElement?.closest('svg') ?? el.closest('svg') ?? el.closest('picture') ?? el
    while (el.parentElement && !isMedia(el) && css(el).display.startsWith('inline') && isText(el.parentElement) && inside(el.parentElement)) el = el.parentElement
    el = listAround(el) ?? el
    if (el === slideRoot() || isBackdrop(el) || isInvisible(el) || isLocked(el)) return null
    return el
  }
  /** Usynlige lag, der dækker slidet, må ikke stå i vejen for det, man kan se under dem. */
  function pickAt(e) {
    const first = pick(e.target)
    if (first || !e.clientX) return first
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const found = pick(el)
      if (found) return found
      if (!inside(el) || isLocked(el) || !isInvisible(el)) return null
    }
    return null
  }

  // ---------- Det, der hører sammen ----------

  /** Grupper i grupper: den yderste står først. */
  const groupsOf = (el) => (el.getAttribute('data-group') ?? '').split(' ').filter(Boolean)
  const setGroups = (el, ids) => (ids.length ? el.setAttribute('data-group', ids.join(' ')) : el.removeAttribute('data-group'))
  const members = (id) => [...document.querySelectorAll(`[data-group~="${CSS.escape(id)}"]`)].filter(inside)
  const together = (el) => (groupsOf(el).length ? members(groupsOf(el)[0]) : [el])
  /** Et kort: en synlig boks med indhold. Store flader, som hele slidet ligger på, tæller ikke med. */
  function isCard(el) {
    if (!el.children.length || isText(el) || isUnit(el) || isBackdrop(el) || isInvisible(el)) return false
    const r = el.getBoundingClientRect()
    return r.width * r.height < W * H * 0.45
  }
  /** De grupper og kort, du har dobbeltklikket dig ind i. Grupper står med deres navn. */
  let opened = new Set()
  function chain(el) {
    const list = []
    for (let p = el; p && p !== slideRoot() && inside(p); p = p.parentElement) list.unshift(p)
    return list
  }
  /** Det yderste, som elementet hører til, og som ikke er åbnet. Det er det, et klik vælger. */
  function whole(el) {
    for (const at of chain(el)) {
      const id = groupsOf(at).find((g) => !opened.has(g))
      if (id) return members(id)
      if (at !== el && !opened.has(at) && isCard(at)) return [at]
    }
    return [el]
  }
  /** Går helt ind til elementet, så det kan vælges alene. */
  function enter(el) {
    opened = new Set(chain(el).flatMap((at) => [...groupsOf(at), ...(at !== el && isCard(at) ? [at] : [])]))
  }
  /** Går ud af alt det, som elementet ikke ligger i. */
  function leave(el) {
    if (!opened.size) return
    const around = el ? chain(el).flatMap((at) => [...groupsOf(at), at]) : []
    opened = new Set([...opened].filter((at) => around.includes(at)))
  }
  function lockedAt(target) {
    const found = (target instanceof Element ? target : null)?.closest('[data-locked]')
    return found && inside(found) ? found : null
  }
  /** Den celle, der sidst blev klikket på. Rækker og kolonner tilføjes derfra. */
  let cell = null
  const cellAt = (target) => (target instanceof Element ? target : target?.parentElement)?.closest('td, th') ?? null
  function select(list) {
    if (cropping && !list.includes(cropping)) stopCrop()
    if (editing && !list.includes(editing)) stopEditing()
    selected = [...new Set(list)]
    refresh()
  }

  // ---------- Træk ----------

  let gesture = null
  function begin(e, move, end) {
    e.preventDefault()
    e.stopPropagation()
    window.focus()
    const start = { x: e.clientX, y: e.clientY }
    gestureId = newId()
    gesture = {
      id: e.pointerId,
      move: (ev) => move(ev.clientX - start.x, ev.clientY - start.y, ev),
      end,
    }
    document.documentElement.setPointerCapture?.(e.pointerId)
  }
  addEventListener('pointermove', (e) => {
    sendCursor(e)
    if (gesture) {
      if (e.pointerId === gesture.id) {
        gesture.move(e)
        if (!marquee) changedLive()
      }
      draw()
      return
    }
    const next = editing ? null : pickAt(e)
    if (next !== hover) {
      hover = next
      draw()
    }
  }, true)
  // Zoom og flytning sker i appen uden om slidet. Herfra sendes kun, hvad hånden gør.
  let panning = false
  const setPanning = (on) => {
    panning = on
    document.documentElement.style.cursor = on ? 'grab' : ''
  }
  function startHand(e) {
    e.preventDefault()
    e.stopPropagation()
    window.focus()
    let last = [e.screenX, e.screenY]
    gesture = { id: e.pointerId, move: (ev) => {
      send('pan', { dx: ev.screenX - last[0], dy: ev.screenY - last[1] })
      last = [ev.screenX, ev.screenY]
    } }
    document.documentElement.setPointerCapture?.(e.pointerId)
  }
  addEventListener('wheel', (e) => {
    const zoom = e.ctrlKey || e.metaKey
    const page = document.scrollingElement
    if (!zoom && page && page.scrollHeight > innerHeight + 1) return
    e.preventDefault()
    const k = e.deltaMode === 1 ? 32 : 1
    send('wheel', { dx: e.deltaX * k, dy: e.deltaY * k, zoom, x: e.clientX, y: e.clientY })
  }, { passive: false, capture: true })
  let pinched = 1
  addEventListener('gesturestart', (e) => { e.preventDefault(); pinched = 1 }, { passive: false })
  addEventListener('gesturechange', (e) => {
    e.preventDefault()
    send('pinch', { factor: e.scale / pinched, x: e.clientX, y: e.clientY })
    pinched = e.scale
  }, { passive: false })
  addEventListener('keyup', (e) => { if (e.key === ' ') setPanning(false) }, true)
  addEventListener('blur', () => setPanning(false))

  function finishGesture(e) {
    if (!gesture || e.pointerId !== gesture.id) return
    const { end } = gesture
    gesture = null
    guides = []
    atEdge = false
    marquee = null
    end?.(e)
    gestureId = ''
    draw()
    loadPostponed()
  }
  addEventListener('pointerup', finishGesture, true)
  addEventListener('pointercancel', finishGesture, true)
  document.documentElement.addEventListener('pointerleave', () => {
    sendCursor(null)
    if (!gesture) { hover = null; draw() }
  })

  function snapLines(exclude) {
    const xs = [0, W / 2, W]
    const ys = [0, H / 2, H]
    const room = area()
    if (room) {
      xs.push(room.left, room.right)
      ys.push(room.top, room.bottom)
    }
    const visit = (el, depth) => {
      if (exclude.includes(el) || el instanceof SVGElement && el.tagName !== 'svg') return
      const r = el.getBoundingClientRect()
      if (r.width && r.height && !isBackdrop(el)) {
        xs.push(r.left, r.left + r.width / 2, r.right)
        ys.push(r.top, r.top + r.height / 2, r.bottom)
      }
      if (depth < 6 && !isText(el) && !isUnit(el) && xs.length < 900) [...el.children].forEach((c) => visit(c, depth + 1))
    }
    roots().forEach((r) => visit(r, 0))
    return { xs, ys }
  }
  /** Mindste ryk, der får et af punkterne til at ramme en linje. */
  function nearest(points, lines) {
    let best = null
    for (const p of points) for (const line of lines) {
      const d = line - p
      if (Math.abs(d) <= 6 / scale && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line }
    }
    return best
  }

  function startMove(e, onClick) {
    let started = null
    begin(e, (dx, dy, ev) => {
      if (!started) {
        if (Math.hypot(dx, dy) * scale < 4) return
        if (ev.altKey) duplicate(0, false)
        const list = movable()
        started = { list: list.map((el) => [el, free(el)]), lines: snapLines(list), from: list.length ? union(list) : null }
      }
      if (!started.from) return
      if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
      guides = []
      if (!ev.metaKey && !ev.ctrlKey) {
        const f = started.from
        const x = nearest([f.left + dx, (f.left + f.right) / 2 + dx, f.right + dx], started.lines.xs)
        const y = nearest([f.top + dy, (f.top + f.bottom) / 2 + dy, f.bottom + dy], started.lines.ys)
        if (x) { dx += x.d; guides.push({ x: x.line }) }
        if (y) { dy += y.d; guides.push({ y: y.line }) }
        const [ix, iy] = inward({ left: f.left + dx, right: f.right + dx, top: f.top + dy, bottom: f.bottom + dy }, f)
        atEdge = !!(ix || iy)
        if (ix) guides = guides.filter((g) => g.x === undefined)
        if (iy) guides = guides.filter((g) => g.y === undefined)
        dx += ix
        dy += iy
      } else atEdge = false
      for (const [el, from] of started.list) centerAt(el, from.cx + dx, from.cy + dy)
    }, () => (started ? changed() : onClick?.()))
  }

  /** Alt, der kan ses, og hvor det kan ses. Tekst fylder kun det, bogstaverne fylder, og ikke hele sin boks. */
  function visibleSpots() {
    const spots = []
    const visit = (el) => {
      if (isLocked(el) || (el instanceof SVGElement && el.tagName !== 'svg')) return
      const r = el.getBoundingClientRect()
      const plain = isInvisible(el) || (isText(el) && css(el).webkitBackgroundClip === 'text') || (isText(el) && hex(css(el).backgroundColor) === '' && css(el).backgroundImage === 'none' && !px(css(el).borderTopWidth))
      if (el !== slideRoot() && !isBackdrop(el) && isText(el) && plain) {
        const range = document.createRange()
        range.selectNodeContents(el)
        const lines = [...range.getClientRects()].filter((l) => l.width && l.height)
        if (lines.length) spots.push([el, lines, r])
      } else if (el !== slideRoot() && !isBackdrop(el) && !plain) {
        if (r.width || r.height) spots.push([el, [r], r])
      } else if (!isText(el) && !isUnit(el)) [...el.children].forEach(visit)
    }
    roots().forEach(visit)
    return spots
  }

  /** Alt, som firkanten rører ved, bliver valgt. Et rent klik på noget låst vælger det, så det kan låses op. */
  function startMarquee(e, add, locked) {
    const before = add ? selected : []
    let spots = null
    const [x, y] = [e.clientX, e.clientY]
    begin(e, (dx, dy) => {
      if (!spots && Math.hypot(dx, dy) * scale < 4) return
      spots ??= visibleSpots()
      marquee = { left: Math.min(x, x + dx), top: Math.min(y, y + dy), right: Math.max(x, x + dx), bottom: Math.max(y, y + dy) }
      const m = marquee
      const touches = (r) => r.left <= m.right && r.right >= m.left && r.top <= m.bottom && r.bottom >= m.top
      const contains = (r) => r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom
      // Det, der dækker hele slidet, ville ellers altid komme med.
      const found = spots.filter(([, parts, r]) => (r.width >= W * 0.95 && r.height >= H * 0.95 ? contains(r) : parts.some(touches))).flatMap(([el]) => whole(el))
      selected = [...new Set([...before, ...found])]
    }, () => (!spots && locked ? select([...before, ...together(locked)]) : refresh()))
  }
  /** Er der valgt flere ting, kan de trækkes fra hele rammen, også mellem dem. */
  function inFrame(e) {
    if (selected.length < 2 || movable().length !== selected.length) return false
    const u = union(selected)
    return e.clientX >= u.left && e.clientX <= u.right && e.clientY >= u.top && e.clientY <= u.bottom
  }

  function startResize(e, el, sx, sy) {
    let resize = null
    let from = null
    let lines = null
    let outer = null
    const corner = sx && sy
    const text = isFlowing(el)
    begin(e, (dx, dy, ev) => {
      if (!resize) {
        resize = sizer(el)
        from = box(el)
        outer = el.getBoundingClientRect()
        lines = snapLines([el])
        if (/^(IMG|VIDEO)$/.test(el.tagName) && !corner && css(el).objectFit === 'fill') el.style.objectFit = 'cover'
      }
      guides = []
      if (!ev.metaKey && !ev.ctrlKey && Math.abs(from.angle % 360) < 0.1) {
        if (sx) {
          const x = nearest([from.cx + (sx * from.w) / 2 + dx], lines.xs)
          if (x) { dx += x.d; guides.push({ x: x.line }) }
        }
        if (sy) {
          const y = nearest([from.cy + (sy * from.h) / 2 + dy], lines.ys)
          if (y) { dy += y.d; guides.push({ y: y.line }) }
        }
      }
      const [lx, ly] = turn(dx, dy, -from.angle)
      let w = Math.max(8, from.w + sx * lx)
      let h = Math.max(4, from.h + sy * ly)
      const free = ev.metaKey || ev.ctrlKey || Math.abs(from.angle % 360) > 0.1
      const [mostW, mostH] = free ? [Infinity, Infinity] : roomFor(outer, sx, sy)
      const keepRatio = corner && (text || isCrop(el) || (isMedia(el) ? !ev.shiftKey : ev.shiftKey))
      if (keepRatio) {
        const s = Math.max(0.05, Math.min(Math.max(w / from.w, h / from.h), mostW / from.w, mostH / from.h))
        atEdge = s < Math.max(w / from.w, h / from.h) - 0.001
        w = from.w * s
        h = from.h * s
      } else {
        atEdge = w > mostW || h > mostH
        w = Math.min(w, Math.max(8, mostW))
        h = Math.min(h, Math.max(4, mostH))
      }
      if (text) resize(w, null, sx, sy, corner ? w / from.w : 1)
      else resize(sx || keepRatio ? w : null, sy || keepRatio ? h : null, sx, sy, isCode(el) && keepRatio ? w / from.w : 1)
    }, () => changed())
  }

  function startScaleAll(e, from, sx, sy) {
    let items = null
    const anchor = { x: sx > 0 ? from.left : from.right, y: sy > 0 ? from.top : from.bottom }
    begin(e, (dx, dy, ev) => {
      items ??= movable().map((el) => [el, sizer(el), box(el)])
      const [mostW, mostH] = ev.metaKey || ev.ctrlKey ? [Infinity, Infinity] : roomFor(from, sx, sy)
      const s = Math.max(0.05, Math.min(Math.max((from.width + sx * dx) / from.width, (from.height + sy * dy) / from.height), mostW / from.width, mostH / from.height))
      for (const [el, resize, b] of items) {
        resize(b.w * s, isFlowing(el) ? null : b.h * s, 0, 0, isFlowing(el) || isCode(el) || el.textContent.trim() ? s : 1)
        centerAt(el, anchor.x + (b.cx - anchor.x) * s, anchor.y + (b.cy - anchor.y) * s)
      }
    }, () => changed())
  }

  // ---------- Beskæring ----------

  /** Rammen, der bliver beskåret lige nu. Billedet ligger i den med mål i procent, så det følger med i størrelse. */
  let cropping = null
  let ghost = null
  /** Billedet, som det var, hvis beskæringen bliver lukket uden ændringer. */
  let uncropped = null
  const inner = (el) => {
    const s = css(el)
    const b = box(el)
    return [b.w - px(s.borderLeftWidth) - px(s.borderRightWidth), b.h - px(s.borderTopWidth) - px(s.borderBottomWidth)]
  }
  function cropRect(el) {
    const [w, h] = inner(el)
    const s = el.firstElementChild.style
    return { x: (px(s.left) * w) / 100, y: (px(s.top) * h) / 100, w: (px(s.width) * w) / 100, h: (px(s.height) * h) / 100 }
  }
  const force = (el, styles) => Object.entries(styles).forEach(([k, v]) => el.style.setProperty(k, v, 'important'))
  function setCropRect(el, r) {
    const [w, h] = inner(el)
    const part = (v, of) => `${Math.round((v / of) * 100000) / 1000}%`
    force(el.firstElementChild, { left: part(r.x, w), top: part(r.y, h), width: part(r.w, w), height: part(r.h, h) })
  }
  const keepCovered = (r, w, h) => ({ ...r, x: Math.min(0, Math.max(w - r.w, r.x)), y: Math.min(0, Math.max(h - r.h, r.y)) })
  /** Hvor bredt billedet mindst skal være for at fylde rammen. */
  const least = (r, w, h) => Math.max(w, (h * r.w) / r.h)
  /** Lægger billedet i en ramme, der overtager dets plads, form og animation. */
  function wrapCrop(img) {
    if (!img.naturalWidth) return null
    const b = box(img)
    const s = css(img)
    const w = document.createElement('div')
    w.setAttribute('data-crop', '')
    const loose = ['absolute', 'fixed'].includes(s.position)
    const taken = {}
    for (const name of ['z-index', 'border-radius', 'box-shadow', 'filter', 'rotate', 'transform', 'clip-path', 'border-top', 'border-right', 'border-bottom', 'border-left']) taken[name] = s.getPropertyValue(name)
    if (!loose) for (const name of ['margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end', 'align-self', 'justify-self', 'vertical-align', 'order', 'float']) taken[name] = s.getPropertyValue(name)
    const fit = s.objectFit
    const at = s.objectPosition.split(' ')
    const opacity = img.hasAttribute('data-sf-show') ? '1' : s.opacity
    const inline = s.display.startsWith('inline')
    for (const { name, value } of [...img.attributes]) if (name.startsWith('data-') && !name.startsWith('data-sf') && name !== 'data-still') {
      w.setAttribute(name, value)
      img.removeAttribute(name)
    }
    img.replaceWith(w)
    w.append(img)
    for (const [name, value] of Object.entries(taken)) if (value && !['none', 'auto', 'normal'].includes(value) && !/^0px none/.test(value)) w.style.setProperty(name, value)
    Object.assign(w.style, { position: loose ? 'absolute' : 'relative', overflow: 'hidden', boxSizing: 'border-box', opacity: opacity === '1' ? '' : opacity, left: '0px', top: '0px' })
    if (!loose) Object.assign(w.style, { display: inline ? 'inline-block' : 'block', flex: 'none' })
    else w.style.margin = '0'
    setWidth(w, b.w)
    setHeight(w, b.h)
    force(img, {
      position: 'absolute', margin: '0', padding: '0', border: '0', 'border-radius': '0', 'box-shadow': 'none', filter: 'none', transform: 'none', rotate: 'none', opacity: '1', float: 'none', 'clip-path': 'none',
      'min-width': '0', 'min-height': '0', 'max-width': 'none', 'max-height': 'none', 'object-fit': 'fill', right: 'auto', bottom: 'auto', 'z-index': 'auto',
    })
    centerAt(w, b.cx, b.cy)
    const [cw, ch] = inner(w)
    const [nw, nh] = [img.naturalWidth, img.naturalHeight]
    const scales = { cover: Math.max(cw / nw, ch / nh), contain: Math.min(cw / nw, ch / nh), 'scale-down': Math.min(1, cw / nw, ch / nh), none: 1 }
    const [iw, ih] = fit === 'fill' || !scales[fit] ? [cw, ch] : [nw * scales[fit], nh * scales[fit]]
    const place = (value, room) => (/%$/.test(value ?? '50%') ? (room * px(value ?? '50%')) / 100 : px(value))
    const r = { x: place(at[0], cw - iw), y: place(at[1], ch - ih), w: iw, h: ih }
    // Viser billedet ikke hele vejen ud, bliver rammen lige så lille som det.
    const [fw, fh] = [Math.min(cw, iw), Math.min(ch, ih)]
    if (cw - fw > 0.5 || ch - fh > 0.5) {
      const [x, y] = [Math.max(0, r.x), Math.max(0, r.y)]
      const [dx, dy] = turn(x + fw / 2 - cw / 2, y + fh / 2 - ch / 2, b.angle)
      setWidth(w, b.w - cw + fw)
      setHeight(w, b.h - ch + fh)
      centerAt(w, b.cx + dx, b.cy + dy)
      r.x -= x
      r.y -= y
    }
    setCropRect(w, r)
    return w
  }
  function startCrop(el) {
    if (isLocked(el) || cropping === el) return
    if (editing) stopEditing()
    stopCrop()
    let frame = el
    if (!isCrop(el)) {
      if (el.tagName !== 'IMG') return
      const before = el.cloneNode(true)
      frame = wrapCrop(el)
      if (!frame) return
      uncropped = { before, html: frame.outerHTML }
    }
    cropping = frame
    hover = null
    selected = [frame]
    refresh()
  }
  function stopCrop() {
    const el = cropping
    if (!el) return
    cropping = null
    const { before, html: same } = uncropped ?? {}
    uncropped = null
    if (before && el.isConnected && el.outerHTML === same) {
      el.replaceWith(before)
      selected = selected.map((s) => (s === el ? before : s))
    }
    changed()
  }
  /** Punktet målt fra rammens hjørne, også når den er drejet. */
  function inCrop(e) {
    const b = box(cropping)
    const [x, y] = turn(e.clientX - b.cx, e.clientY - b.cy, -b.angle)
    const r = cropRect(cropping)
    const [px0, py0] = [x + b.w / 2, y + b.h / 2]
    return (px0 >= 0 && py0 >= 0 && px0 <= b.w && py0 <= b.h) || (px0 >= r.x && py0 >= r.y && px0 <= r.x + r.w && py0 <= r.y + r.h)
  }
  function startPan(e) {
    const el = cropping
    const r = cropRect(el)
    const [w, h] = inner(el)
    const { angle } = box(el)
    begin(e, (dx, dy) => {
      const [lx, ly] = turn(dx, dy, -angle)
      setCropRect(el, keepCovered({ ...r, x: r.x + lx, y: r.y + ly }, w, h))
    }, () => changed())
  }
  /** Rammen ændrer sig, og billedet bliver stående. */
  function startCut(e, el, sx, sy) {
    let from = null
    begin(e, (dx, dy) => {
      from ??= { r: cropRect(el), size: inner(el), resize: sizer(el), b: box(el) }
      const { r, size: [w, h], b } = from
      const [lx, ly] = turn(dx, dy, -b.angle)
      const between = (v, lo, hi) => Math.min(Math.max(lo, hi), Math.max(lo, v))
      const left = sx < 0 ? between(lx, Math.min(0, r.x), w - 16) : 0
      const right = sx > 0 ? between(lx, 16 - w, Math.max(0, r.x + r.w - w)) : 0
      const top = sy < 0 ? between(ly, Math.min(0, r.y), h - 16) : 0
      const bottom = sy > 0 ? between(ly, 16 - h, Math.max(0, r.y + r.h - h)) : 0
      from.resize(b.w - left + right, b.h - top + bottom, sx, sy)
      setCropRect(el, { ...r, x: r.x - left, y: r.y - top })
    }, () => changed())
  }
  function zoomCrop(z) {
    const el = selected[0]
    if (!el || !isCrop(el) || isLocked(el)) return
    const r = cropRect(el)
    const [w, h] = inner(el)
    const width = least(r, w, h) * Math.max(1, Math.min(8, z))
    const height = (width * r.h) / r.w
    const [fx, fy] = [(w / 2 - r.x) / r.w, (h / 2 - r.y) / r.h]
    setCropRect(el, keepCovered({ x: w / 2 - fx * width, y: h / 2 - fy * height, w: width, h: height }, w, h))
    changed('cropZoom')
  }
  /** Viser hele billedet igen i den størrelse, det har. */
  function resetCrop() {
    const el = selected[0]
    if (!el || !isCrop(el) || isLocked(el)) return
    const r = cropRect(el)
    const resize = sizer(el)
    const b = box(el)
    const [w, h] = inner(el)
    const s = Math.min(1, (W * 0.92) / r.w, (H * 0.92) / r.h)
    const [dx, dy] = turn(r.x + r.w / 2 - w / 2, r.y + r.h / 2 - h / 2, b.angle)
    resize(b.w - w + r.w * s, b.h - h + r.h * s, 0, 0)
    centerAt(el, b.cx + dx, b.cy + dy)
    const u = el.getBoundingClientRect()
    if (u.left < 0 || u.top < 0 || u.right > W || u.bottom > H) centerAt(el, Math.min(W - u.width / 2, Math.max(u.width / 2, b.cx + dx)), Math.min(H - u.height / 2, Math.max(u.height / 2, b.cy + dy)))
    const [cw, ch] = inner(el)
    setCropRect(el, { x: 0, y: 0, w: cw, h: ch })
    changed()
  }
  /** Et nyt billede fylder den samme ramme. */
  function refit(el, img) {
    const [w, h] = inner(el)
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight)
    const [iw, ih] = [img.naturalWidth * s, img.naturalHeight * s]
    setCropRect(el, { x: (w - iw) / 2, y: (h - ih) / 2, w: iw, h: ih })
  }

  function setAngle(el, total) {
    const style = css(el)
    const current = style.rotate && style.rotate !== 'none' ? px(style.rotate) : 0
    const wanted = current + total - (ownAngle(el) + outerAngle(el))
    const value = Math.round((((wanted % 360) + 540) % 360 - 180) * 10) / 10
    el.style.rotate = value ? `${value}deg` : 'none'
  }
  function startRotate(e, el) {
    const b = free(el)
    const first = Math.atan2(e.clientY - b.cy, e.clientX - b.cx)
    begin(e, (_dx, _dy, ev) => {
      let angle = b.angle + ((Math.atan2(ev.clientY - b.cy, ev.clientX - b.cx) - first) * 180) / Math.PI
      const step = ev.shiftKey ? 15 : 45
      const near = Math.round(angle / step) * step
      if (ev.shiftKey || Math.abs(angle - near) < 3) angle = near
      setAngle(el, angle)
      centerAt(el, b.cx, b.cy)
    }, () => changed())
  }

  addEventListener('pointerdown', (e) => {
    if (e.button === 1 || (panning && e.button === 0)) return startHand(e)
    // Ctrl-klik er højreklik på Mac
    if (e.button !== 0 || (e.ctrlKey && mac)) return
    if (previews.length) stopPreview()
    if (e.target === host) return // håndtagene klarer sig selv
    if (editing?.contains(e.target)) return
    if (cropping) {
      if (inCrop(e)) return startPan(e)
      stopCrop()
    }
    const el = pickAt(e)
    const next = el && isTable(el) ? cellAt(e.target) : null
    if (next && editing && el.contains(editing)) {
      e.preventDefault()
      stopEditing()
      cell = next
      return startEditing(next, e)
    }
    cell = next
    if (editing) stopEditing()
    // Trækkes der, flytter det valgte sig. Er det kun et klik, gælder klikket det, der ligger under musen.
    if (!e.shiftKey && !selected.some((s) => el && s.contains(el)) && inFrame(e)) {
      return startMove(e, () => {
        leave(el)
        const locked = el ? null : lockedAt(e.target)
        select(el ? whole(el) : locked && !isBackdrop(locked) ? together(locked) : [])
      })
    }
    leave(el)
    if (!el) {
      if (!e.shiftKey) select([])
      const locked = lockedAt(e.target)
      startMarquee(e, e.shiftKey, locked && !isBackdrop(locked) ? locked : null)
      return
    }
    const group = whole(el)
    if (e.shiftKey) {
      const on = group.every((g) => selected.includes(g))
      select(on ? selected.filter((s) => !group.includes(s)) : [...selected, ...group])
      return startMove(e)
    }
    // Ligger klikket i noget, der allerede er valgt, trækkes det hele. Dobbeltklik går ind i det.
    if (selected.some((s) => s.contains(el))) return startMove(e, () => select(group))
    select(group)
    startMove(e)
  }, true)

  addEventListener('dblclick', (e) => {
    if (editing) return
    if (cropping) return stopCrop()
    // e.target er ændret af pointer capture
    const el = pickAt({ target: document.elementFromPoint(e.clientX, e.clientY), clientX: e.clientX, clientY: e.clientY })
    if (!el) return
    e.preventDefault()
    enter(el)
    select([el])
    if (isText(el)) startEditing(el, e)
    else if (isCode(el)) send('openCode', { id: el.getAttribute('data-code') })
    else if (isSpot(el)) send('pickImage')
    else if (isCrop(el) || el.tagName === 'IMG') startCrop(el)
    else if (isTable(el)) {
      cell = cellAt(document.elementFromPoint(e.clientX, e.clientY)) ?? el.querySelector('td, th')
      if (cell) startEditing(cell, e)
    } else if (el.tagName === 'DIV' && !el.children.length && !isMedia(el)) startInside(el)
  }, true)
  addEventListener('click', (e) => e.preventDefault(), true)
  addEventListener('submit', (e) => e.preventDefault(), true)
  addEventListener('dragstart', (e) => e.preventDefault(), true)

  addEventListener('contextmenu', (e) => {
    fixing = wrongAt(e) ?? null
    // Midt i teksten er det systemets egen menu, medmindre ordet er stavet forkert.
    if (editing?.contains(e.target)) {
      if (!fixing) return
      e.preventDefault()
      return send('menu', { x: e.clientX, y: e.clientY, word: fixing.word, only: true })
    }
    e.preventDefault()
    if (editing) stopEditing()
    gesture = null
    marquee = null
    guides = []
    if (e.target !== host) {
      const el = pickAt(e) ?? lockedAt(e.target)
      leave(el)
      if (!el) select([])
      else if (!selected.some((s) => s.contains(el))) select(isLocked(el) ? together(el) : whole(el))
      cell = el && isTable(el) ? cellAt(e.target) : null
      draw()
    }
    send('menu', { x: e.clientX, y: e.clientY, word: fixing?.word ?? '' })
  }, true)

  // ---------- Skriv ----------

  function startEditing(el, at) {
    if (isLocked(el)) return
    editing = el
    el.setAttribute('contenteditable', 'true')
    // Offstage har sin egen stavekontrol
    el.setAttribute('spellcheck', 'false')
    el.focus({ preventScroll: true })
    const selection = getSelection()
    if (at && document.caretRangeFromPoint) {
      const caret = document.caretRangeFromPoint(at.clientX, at.clientY)
      if (caret && el.contains(caret.startContainer)) {
        selection.removeAllRanges()
        selection.addRange(caret)
      }
    } else {
      selection.selectAllChildren(el)
    }
    refresh()
  }
  /** Skriv midt i en form. */
  function startInside(el) {
    if (isLocked(el)) return
    const fill = hex(css(el).backgroundColor)
    const dark = fill && [1, 3, 5].reduce((sum, i, n) => sum + parseInt(fill.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][n], 0) < 150
    Object.assign(el.style, { display: 'grid', placeContent: 'center', textAlign: 'center', color: dark ? '#ffffff' : '#14181a' })
    const p = document.createElement('p')
    p.style.cssText = `margin:0;font-size:${Math.max(24, Math.min(48, Math.round(el.offsetHeight / 6)))}px;line-height:1.2;font-weight:600;min-width:1em`
    el.append(p)
    enter(p)
    select([p])
    startEditing(p)
  }
  function stopEditing() {
    const el = editing
    if (!el) return
    if (!el.textContent.trim() && el.tagName === 'P' && el.parentElement?.children.length === 1 && el.parentElement.style.placeContent === 'center') {
      const box = el.parentElement
      editing = null
      range = null
      el.remove()
      return select([box])
    }
    editing = null
    range = null
    el.removeAttribute('contenteditable')
    el.removeAttribute('spellcheck')
    getSelection().removeAllRanges()
    el.blur()
    changed('text')
  }
  addEventListener('compositionstart', () => { composing = true }, true)
  addEventListener('compositionend', () => {
    composing = false
    loadPostponed()
  }, true)
  addEventListener('input', () => {
    if (!editing) return
    wroteAt = performance.now()
    // Er alt slettet, skal listen stadig have et punkt at skrive i.
    if (/^(UL|OL)$/.test(editing.tagName) && !editing.querySelector('li')) {
      editing.innerHTML = '<li><br></li>'
      getSelection().collapse(editing.firstElementChild, 0)
    }
    changed('text')
  }, true)
  document.addEventListener('selectionchange', () => {
    const selection = getSelection()
    if (!editing || !selection.rangeCount) return
    const next = selection.getRangeAt(0)
    if (editing.contains(next.commonAncestorContainer)) range = next.collapsed ? null : next.cloneRange()
  })

  // ---------- Lister ----------

  const pointAt = () => {
    const at = getSelection().focusNode
    const li = (at?.nodeType === 1 ? at : at?.parentElement)?.closest('li')
    return li && editing?.contains(li) ? li : null
  }
  /** Tab gør punktet til et underpunkt, og Shift+Tab gør det modsatte. Markøren bliver, hvor den er. */
  function indent(li, out) {
    const { focusNode, focusOffset } = getSelection()
    if (out) {
      const outer = li.parentElement.closest('li')
      if (!outer || !editing.contains(outer)) return
      const later = [...li.parentElement.children].slice([...li.parentElement.children].indexOf(li) + 1)
      const list = li.parentElement
      if (later.length) {
        const rest = list.cloneNode(false)
        rest.append(...later)
        li.append(rest)
      }
      outer.after(li)
      if (!list.children.length) list.remove()
    } else {
      const before = li.previousElementSibling
      if (!before) return
      let list = [...before.children].find((c) => /^(UL|OL)$/.test(c.tagName))
      if (!list) {
        list = document.createElement(li.parentElement.tagName)
        list.style.cssText = 'margin:0;padding-left:1.15em'
        before.append(list)
      }
      list.append(li)
    }
    if (focusNode?.isConnected) getSelection().collapse(focusNode, focusOffset)
    changed('text')
  }
  /** Skifter elementets tag, men beholder udseendet og pladsen. */
  function retag(el, tag) {
    const next = document.createElement(tag)
    const names = ['font-size', 'font-weight', 'font-style', 'font-family', 'line-height', 'letter-spacing', 'color', 'text-align', 'text-transform', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left']
    const before = Object.fromEntries(names.map((n) => [n, css(el).getPropertyValue(n)]))
    const line = px(before['line-height']) / px(before['font-size'])
    for (const { name, value } of [...el.attributes]) next.setAttribute(name, value)
    next.append(...el.childNodes)
    el.replaceWith(next)
    for (const name of names) {
      if (css(next).getPropertyValue(name) === before[name]) continue
      next.style.setProperty(name, name === 'line-height' && line ? String(Math.round(line * 1000) / 1000) : before[name])
    }
    selected = selected.map((s) => (s === el ? next : s))
    return next
  }
  /** Linjerne i en tekst: ved linjeskift og ved afsnit inde i den. */
  function linesOf(el) {
    const lines = [document.createDocumentFragment()]
    const fresh = () => { if (lines.at(-1).textContent.trim()) lines.push(document.createDocumentFragment()) }
    for (const node of [...el.childNodes]) {
      if (node.nodeName === 'BR') lines.push(document.createDocumentFragment())
      else if (node.nodeType === 1 && /^(DIV|P)$/.test(node.tagName)) {
        fresh()
        for (const part of linesOf(node)) lines.push(part)
        lines.push(document.createDocumentFragment())
      } else if (node.nodeType === 3 && css(el).whiteSpace.startsWith('pre')) {
        node.data.split('\n').forEach((text, i) => {
          if (i) lines.push(document.createDocumentFragment())
          lines.at(-1).append(text)
        })
      } else lines.at(-1).append(node)
    }
    return lines.filter((l) => l.textContent.trim())
  }
  function toggleList(tag) {
    const typing = !!editing
    if (editing) stopEditing()
    const done = selected.filter((el) => isText(el) && !isLocked(el) && !isCell(el)).map((el) => {
      if (el.tagName === tag) {
        const p = retag(el, 'p')
        const points = [...p.querySelectorAll('li')]
        points.forEach((li) => li.querySelectorAll(':scope > ul, :scope > ol').forEach((l) => l.remove()))
        p.replaceChildren(...points.flatMap((li, i) => [...(i ? [document.createElement('br')] : []), ...li.childNodes]))
        for (const name of ['list-style-type', 'padding-left']) p.style.removeProperty(name)
        return p
      }
      if (/^(UL|OL)$/.test(el.tagName)) {
        const list = retag(el, tag)
        setStyle(list, 'list-style-type', tag === 'OL' ? 'decimal' : 'disc')
        return list
      }
      const lines = linesOf(el)
      const list = retag(el, tag)
      list.replaceChildren(...(lines.length ? lines : [document.createDocumentFragment()]).map((line) => {
        const li = document.createElement('li')
        li.style.fontSize = 'inherit'
        li.append(line)
        if (!li.childNodes.length) li.append(document.createElement('br'))
        return li
      }))
      list.style.paddingLeft = tag === 'OL' ? '1.35em' : '1.15em'
      setStyle(list, 'list-style-type', tag === 'OL' ? 'decimal' : 'disc')
      if (list.style.whiteSpace.startsWith('pre')) list.style.removeProperty('white-space')
      return list
    })
    if (!done.length) return
    select(done)
    changed()
    if (typing && done.length === 1) {
      startEditing(done[0])
      getSelection().collapseToEnd()
    }
  }

  // ---------- Links ----------

  const linkAt = () => {
    const at = range?.startContainer ?? getSelection().focusNode
    const a = (at?.nodeType === 1 ? (at.childNodes[range?.startOffset ?? 0]?.nodeType === 1 ? at.childNodes[range?.startOffset ?? 0] : at) : at?.parentElement)?.closest?.('a[href]')
    return a && editing?.contains(a) ? a : null
  }
  /** Er der markeret ord, gælder linket dem. Ellers gælder det hele elementet. */
  function setLink(to) {
    if (!/^(https?:\/\/|mailto:|#slide-)[^\s"<>]+$/i.test(to) && to) return
    const a = editing ? linkAt() : null
    if (a) {
      if (to) a.setAttribute('href', to)
      else a.replaceWith(...a.childNodes)
      return changed()
    }
    if (editing && range) {
      if (!to) return
      const next = document.createElement('a')
      next.setAttribute('href', to)
      next.style.cssText = 'color:inherit;text-decoration:underline'
      next.append(range.extractContents())
      next.querySelectorAll('a').forEach((old) => old.replaceWith(...old.childNodes))
      range.insertNode(next)
      const all = document.createRange()
      all.selectNodeContents(next)
      getSelection().removeAllRanges()
      getSelection().addRange(all)
      range = all.cloneRange()
      return changed()
    }
    for (const el of selected.filter((s) => !isLocked(s))) {
      if (el.tagName === 'A' && to) el.setAttribute('href', to)
      else to ? el.setAttribute('data-link', to) : el.removeAttribute('data-link')
      if (el.tagName === 'A' && !to) el.removeAttribute('href')
    }
    changed()
  }

  // ---------- Lodret placering ----------

  /** Er der plads over eller under teksten? */
  function roomy(el) {
    if (isTable(el)) return true
    if (isMedia(el) || !el.textContent.trim()) return false
    if (!isText(el)) return kind(el) === 'box' && !isInvisible(el)
    // Uden en fast højde er boksen altid lige så høj som listen.
    if (isList(el) && !el.style.height) return false
    const text = document.createRange()
    text.selectNodeContents(el)
    return el.clientHeight - px(css(el).paddingTop) - px(css(el).paddingBottom) - text.getBoundingClientRect().height > Math.max(6, px(css(el).lineHeight) * 0.6)
  }
  const layoutOf = (el) => (css(el).display.includes('flex') ? (css(el).flexDirection.startsWith('column') ? 'justify-content' : 'align-items') : 'align-content')
  function vertical(el) {
    const value = isTable(el) ? css(el.querySelector('td, th') ?? el).verticalAlign : css(el).getPropertyValue(layoutOf(el))
    return /center|middle/.test(value) ? 'middle' : /end|bottom/.test(value) ? 'bottom' : 'top'
  }
  function setVertical(where) {
    for (const el of selected.filter((s) => !isLocked(s) && roomy(s))) {
      if (isTable(el)) {
        el.querySelectorAll('td, th').forEach((c) => setStyle(c, 'vertical-align', where))
        continue
      }
      // En boks med afsnit i bliver til en søjle. Ren tekst skal blive ved med at være én tekst.
      if (!/flex|grid/.test(css(el).display) && !isText(el)) Object.assign(el.style, { display: 'flex', flexDirection: 'column' })
      const name = layoutOf(el)
      setStyle(el, name, { top: 'start', middle: 'center', bottom: 'end' }[where].replace(/^(start|end)$/, name === 'align-content' ? '$1' : 'flex-$1'))
    }
    changed()
  }

  // ---------- Udseende ----------

  /** Bruger kun !important, når slidens egen CSS ellers ville vinde. */
  function setStyle(el, name, value) {
    el.style.setProperty(name, value)
    const normal = css(el).getPropertyValue(name)
    el.style.setProperty(name, value, 'important')
    if (css(el).getPropertyValue(name) === normal) el.style.setProperty(name, value)
    if (name === 'opacity') el.removeAttribute('data-sf-show')
    if (name === 'color' && css(el).webkitTextFillColor !== css(el).color) el.style.webkitTextFillColor = value
  }
  function applyStyles(styles, key) {
    const entries = Object.entries(styles)
    const forText = entries.every(([name]) => TEXT_STYLES.includes(name) || name === 'font-size')
    if (editing && range && forText) {
      const span = document.createElement('span')
      const current = range
      // Er præcis det samme stykke allerede pakket ind, genbruges det.
      const only = current.startContainer === current.endContainer && current.startContainer.nodeType === 1 && current.endOffset - current.startOffset === 1
        ? current.startContainer.childNodes[current.startOffset] : null
      const target = only?.nodeName === 'SPAN' ? only : span
      if (target === span) {
        span.append(current.extractContents())
        current.insertNode(span)
      }
      for (const [name, value] of entries) {
        target.querySelectorAll('[style]').forEach((e) => e.style.removeProperty(name))
        setStyle(target, name, value)
      }
      const next = document.createRange()
      next.selectNode(target)
      getSelection().removeAllRanges()
      getSelection().addRange(next)
      range = next.cloneRange()
      return changed(key)
    }
    for (const el of selected.filter((s) => !isLocked(s))) {
      for (const [name, value] of entries) {
        setStyle(el, name, value)
        if (name === 'font-size' && isList(el)) for (const li of el.querySelectorAll('li')) if (css(li).fontSize !== css(el).fontSize) li.style.setProperty('font-size', 'inherit', 'important')
        if (TEXT_STYLES.includes(name) && !isMedia(el)) {
          for (const child of el.querySelectorAll('*')) {
            if (isList(el) ? css(child).getPropertyValue(name) !== css(el).getPropertyValue(name) && (child.tagName === 'LI' || child.style.getPropertyValue(name)) : isText(el) ? child.style.getPropertyValue(name) : hasText(child) && !child.closest('svg')) setStyle(child, name, value)
          }
        }
      }
    }
    changed(key)
  }

  function backgroundTarget() {
    const root = slideRoot()
    if (!root) return null
    const layers = [...root.querySelectorAll('*')].filter((el) => el instanceof HTMLElement && isBackdrop(el) && (css(el).backgroundColor !== 'rgba(0, 0, 0, 0)' || css(el).backgroundImage !== 'none'))
    return layers.at(-1) ?? root
  }

  // ---------- Kommandoer ----------

  function append(el) {
    const parentEl = slideRoot()
    if (parentEl) {
      if (css(parentEl).position === 'static') parentEl.style.position = 'relative'
      parentEl.append(el)
    } else {
      ;[...commentNodes()].find((n) => n.data === 'sf-end').before(el)
    }
  }
  const topZ = () => Math.max(0, ...roots().flatMap((r) => [...r.querySelectorAll('*')]).map((el) => Number(css(el).zIndex) || 0))

  function detach(el, b) {
    Object.assign(el.style, { position: 'absolute', margin: '0', right: 'auto', bottom: 'auto', left: '0px', top: '0px' })
    setWidth(el, b.w)
    if (!isFlowing(el)) setHeight(el, b.h)
    centerAt(el, b.cx, b.cy)
  }
  /** Kopier får deres egne grupper og er ikke låst. */
  function renew(el, ids) {
    for (const e of [el, ...el.querySelectorAll('[data-group], [data-locked]')]) {
      setGroups(e, groupsOf(e).map((g) => (ids[g] ??= newId())))
      e.removeAttribute('data-locked')
    }
    // Kopien får sin egen kode, så den ene kan rettes uden den anden.
    for (const e of [el, ...el.querySelectorAll('[data-code]')]) {
      const old = e.getAttribute('data-code')
      const code = pastedCode(e) ?? codes[old]
      if (!old || !code) continue
      const id = newId()
      e.setAttribute('data-code', id)
      codes = { ...codes, [id]: code }
      send('codeNew', { id, code })
    }
  }
  /** Koden følger med på udklipsholderen, så den også kommer med til en anden præsentation. */
  function pastedCode(el) {
    const text = el.getAttribute('data-code-copy')
    el.removeAttribute('data-code-copy')
    try {
      const c = JSON.parse(text)
      return c && Object.fromEntries(['html', 'css', 'js', 'start'].map((k) => [k, typeof c[k] === 'string' ? c[k] : '']))
    } catch { return null }
  }
  function duplicate(offset = 30, save = true) {
    const groups = {}
    const copies = topmost(selected).map((el) => {
      const b = box(el)
      const copy = el.cloneNode(true)
      TEMPORARY.filter((a) => a !== 'data-sf-show').forEach((a) => copy.removeAttribute(a))
      for (const c of [copy, ...copy.querySelectorAll('[data-comments]')]) c.removeAttribute('data-comments')
      renew(copy, groups)
      el.parentElement.append(copy)
      detach(copy, { ...b, cx: b.cx + offset, cy: b.cy + offset })
      if (offset) keepIn(copy, el.getBoundingClientRect())
      return copy
    })
    select(copies)
    if (save) changed('copy')
  }
  const newId = () => Math.random().toString(36).slice(2, 9)

  /** Kopien får sit udseende med, så den ser ens ud på et slide med anden CSS. */
  const BAKED = `display flex-direction flex-wrap align-items justify-content gap grid-template-columns grid-template-rows color
    font-family font-size font-weight font-style line-height letter-spacing text-align text-transform text-decoration-line white-space
    background-color background-image background-size background-position background-repeat background-clip -webkit-text-fill-color
    border-top border-right border-bottom border-left border-radius box-shadow padding-top padding-right padding-bottom padding-left
    margin-top margin-right margin-bottom margin-left opacity object-fit clip-path filter list-style-type fill stroke stroke-width`.split(/\s+/)
  function bake(el) {
    const copy = el.cloneNode(true)
    const originals = [el, ...el.querySelectorAll('*')]
    ;[copy, ...copy.querySelectorAll('*')].forEach((target, i) => {
      const original = originals[i]
      const plain = original.namespaceURI === 'http://www.w3.org/2000/svg' ? document.createElementNS(original.namespaceURI, original.tagName) : document.createElement(original.tagName)
      ref.append(plain)
      const [is, normal] = [css(original), css(plain)]
      const styles = BAKED.map((name) => [name, is.getPropertyValue(name)]).filter(([name, value]) => value !== normal.getPropertyValue(name))
      const inherited = i > 0 ? css(original.parentElement) : null
      plain.remove()
      for (const [name, value] of styles) {
        const inherits = /^(color|font|line-height|letter|text-(align|transform)|white|-webkit-text|list|fill|stroke)/.test(name)
        if (!(inherits && inherited?.getPropertyValue(name) === value)) target.style.setProperty(name, value)
      }
      TEMPORARY.forEach((a) => target.removeAttribute(a))
      target.removeAttribute('data-comments')
      const code = codes[original.getAttribute('data-code')]
      if (code) target.setAttribute('data-code-copy', JSON.stringify(code))
      target.removeAttribute('class')
      target.removeAttribute('id')
    })
    const b = box(el)
    copy.setAttribute('data-sf-box', [b.cx, b.cy, b.w, b.h].map(round).join(' '))
    return copy.outerHTML
  }
  const copied = () => `<div data-offstage="${source}">${topmost(selected).map(bake).join('')}</div>`

  function pasteClip(text) {
    const template = document.createElement('template')
    template.innerHTML = text
    const wrapper = template.content.querySelector('[data-offstage]')
    if (!wrapper) return
    const groups = {}
    const added = [...wrapper.children].map((node) => {
      const el = document.importNode(node, true)
      const [cx, cy, w, h] = (el.getAttribute('data-sf-box') ?? '960 540 600 200').split(' ').map(Number)
      el.removeAttribute('data-sf-box')
      el.querySelectorAll('script').forEach((s) => s.remove())
      renew(el, groups)
      append(el)
      // Rykkes lidt, hvis der allerede ligger noget præcis der.
      const taken = roots().flatMap((r) => [...r.querySelectorAll('*')]).some((o) => o !== el && !el.contains(o) && Math.abs(box(o).cx - cx) < 1 && Math.abs(box(o).cy - cy) < 1)
      const offset = taken ? 30 : 0
      detach(el, { cx: cx + offset, cy: cy + offset, w, h })
      keepIn(el)
      return el
    })
    select(added)
    changed('copy')
  }

  /** En plads til et billede fra et layout. */
  const isSpot = (el) => el.hasAttribute('data-placeholder')
  function fillSpot(spot, el) {
    const s = spot.style
    el.style.cssText = s.cssText
    for (const name of ['border', 'background']) el.style.removeProperty(name)
    el.style.objectFit = 'cover'
    for (const { name, value } of [...spot.attributes]) if (name.startsWith('data-') && name !== 'data-placeholder' && !name.startsWith('data-sf')) el.setAttribute(name, value)
    spot.replaceWith(el)
    select([el])
    changed()
  }

  /** Et langt spørgsmål skal kunne være på slidet med det samme. */
  function fit(el) {
    for (let i = 0; i < 4; i++) {
      const height = el.getBoundingClientRect().height
      if (height <= H * 0.8) return
      el.style.fontSize = `${round(px(css(el).fontSize) * Math.max(0.5, (H * 0.78) / height))}px`
    }
  }
  function insert(text, edit) {
    const template = document.createElement('template')
    template.innerHTML = text
    const el = document.importNode(template.content.firstElementChild, true)
    if (/^(IMG|VIDEO)$/.test(el.tagName) && selected.length === 1 && isSpot(selected[0])) return fillSpot(selected[0], el)
    if (topZ() > 0) el.style.zIndex = String(topZ() + 1)
    append(el)
    if (isText(el)) {
      const least = { P: 40, H2: 60 }[el.tagName] ?? 96
      if (px(css(el).fontSize) < least) el.style.fontSize = `${least}px`
    }
    if (isChart(el) || isTable(el)) fit(el)
    if (isCode(el)) runCodes()
    const settle = () => {
      const natural = el.naturalWidth || el.videoWidth
      if (natural) {
        const height = el.naturalHeight || el.videoHeight
        const s = Math.min(1, Math.min(1200, W - 2 * (margin?.x ?? 0)) / natural, Math.min(800, H - 2 * (margin?.y ?? 0)) / height)
        setWidth(el, natural * s)
        setHeight(el, height * s)
      }
      if (margin && isFlowing(el) && el.offsetWidth > W - 2 * margin.x) setWidth(el, W - 2 * margin.x)
      centerAt(el, W / 2, H / 2)
      select([el])
      changed(isCode(el) ? 'copy' : '')
      if (edit) startEditing(el)
    }
    if (el.tagName === 'IMG' || el.tagName === 'VIDEO') {
      el.addEventListener(el.tagName === 'IMG' ? 'load' : 'loadedmetadata', settle, { once: true })
      el.addEventListener('error', () => { el.remove(); send('failed', { message: 'Filen kunne ikke vises.' }) }, { once: true })
    } else settle()
  }

  /** Flere elementer, der hører sammen som en gruppe. */
  function insertMany(text) {
    const template = document.createElement('template')
    template.innerHTML = text
    const group = newId()
    const z = topZ()
    const added = [...template.content.children].map((node) => {
      const el = document.importNode(node, true)
      el.setAttribute('data-group', group)
      if (z > 0) el.style.zIndex = String(z + 1)
      append(el)
      return el
    })
    select(added)
    changed()
  }

  // ---------- Tabeller ----------

  const tableOf = () => (selected.length === 1 && isTable(selected[0]) && !isLocked(selected[0]) ? selected[0] : null)
  const rowsOf = (table) => [...table.querySelectorAll('tr')]
  function table(action) {
    const el = tableOf()
    if (!el) return
    if (editing) stopEditing()
    const rows = rowsOf(el)
    const current = cell?.isConnected && el.contains(cell) ? cell : rows.at(-1)?.lastElementChild
    if (!current) return
    const row = current.closest('tr')
    const column = [...row.children].indexOf(current)
    const empty = (like, tag = like.tagName) => {
      const copy = document.createElement(tag)
      copy.style.cssText = like.style.cssText
      copy.className = like.className
      return copy
    }
    if (action === 'rowAdd') {
      // Under overskriften skal den nye række ligne en almindelig række.
      const like = row.closest('thead') ? rows.find((r) => !r.closest('thead')) ?? row : row
      const added = document.createElement('tr')
      added.append(...[...like.children].map((c) => empty(c)))
      if (row.closest('thead')) (el.tBodies[0] ?? el.appendChild(document.createElement('tbody'))).prepend(added)
      else row.after(added)
      cell = added.children[column]
    } else if (action === 'rowDelete' && rows.length > 1) {
      cell = (rows[rows.indexOf(row) + 1] ?? rows[rows.indexOf(row) - 1])?.children[column] ?? null
      row.remove()
    } else if (action === 'columnAdd') {
      for (const r of rows) (r.children[column] ?? r.lastElementChild)?.after(empty(r.children[column] ?? r.lastElementChild))
      cell = row.children[column + 1]
    } else if (action === 'columnDelete' && row.children.length > 1) {
      for (const r of rows) r.children[column]?.remove()
      cell = row.children[Math.min(column, row.children.length - 1)]
    }
    changed()
  }
  function fill(start, lines) {
    const rows = rowsOf(start.closest('table'))
    const [top, left] = [rows.indexOf(start.closest('tr')), [...start.parentElement.children].indexOf(start)]
    lines.forEach((values, r) => values.forEach((value, c) => {
      const target = rows[top + r]?.children[left + c]
      if (target) target.textContent = value
    }))
    changed()
  }
  const grid = (text) => {
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((r) => r.split('\t').map((v) => v.trim()))
    return rows.length <= 60 && rows[0].length > 1 && rows[0].length <= 14 && rows.every((r) => r.length === rows[0].length) ? rows : null
  }

  /** Det valgte som hele ting: en gruppe tæller som én, så den ikke bliver skilt ad. */
  function units() {
    const found = new Map()
    for (const el of movable()) {
      const first = whole(el)[0]
      found.set(first, [...(found.get(first) ?? []), el])
    }
    return [...found.values()]
  }
  function shift(list, dx, dy) {
    for (const el of list) {
      const b = free(el)
      centerAt(el, b.cx + dx, b.cy + dy)
    }
  }
  function alignTo(side) {
    const list = units()
    if (!list.length) return
    const frame = list.length > 1 ? union(list.flat()) : area() ?? { left: 0, top: 0, right: W, bottom: H }
    for (const unit of list) {
      const r = union(unit)
      const dx = { left: frame.left - r.left, center: (frame.left + frame.right - r.left - r.right) / 2, right: frame.right - r.right }[side]
      const dy = { top: frame.top - r.top, middle: (frame.top + frame.bottom - r.top - r.bottom) / 2, bottom: frame.bottom - r.bottom }[side]
      shift(unit, dx ?? 0, dy ?? 0)
    }
    changed()
  }
  function distribute(horizontal) {
    const [start, size] = horizontal ? ['left', 'width'] : ['top', 'height']
    const items = units().map((unit) => ({ unit, r: union(unit) })).sort((a, b) => a.r[start] - b.r[start])
    if (items.length < 3) return
    const u = union(items.flatMap((i) => i.unit))
    const gap = (u[size] - items.reduce((sum, i) => sum + i.r[size], 0)) / (items.length - 1)
    let at = u[start]
    for (const { unit, r } of items) {
      const by = at - r[start]
      shift(unit, horizontal ? by : 0, horizontal ? 0 : by)
      at += r[size] + gap
    }
    changed()
  }

  function order(where) {
    for (const el of topmost(selected).filter((e) => !isLocked(e))) {
      if (css(el).position === 'static') el.style.position = 'relative'
      const others = [...el.parentElement.children].filter((c) => c !== el && !selected.includes(c)).map((c) => Number(css(c).zIndex) || 0)
      const now = Number(css(el).zIndex) || 0
      const z = { front: Math.max(0, ...others) + 1, back: Math.min(0, ...others) - 1, forward: now + 1, backward: now - 1 }[where]
      el.style.zIndex = String(z)
      // Holder negative lag foran forælderens egen baggrund.
      if (z < 0) el.parentElement.style.isolation = 'isolate'
    }
    changed()
  }

  function nudge(dx, dy) {
    const list = movable()
    if (list.length) {
      const f = union(list)
      const [ix, iy] = inward({ left: f.left + dx, right: f.right + dx, top: f.top + dy, bottom: f.bottom + dy }, f)
      dx += ix
      dy += iy
    }
    for (const el of list) {
      const b = free(el)
      centerAt(el, b.cx + dx, b.cy + dy)
    }
    changed('nudge')
  }

  /** De yderste ting på slidet, uden baggrunden. */
  function tops() {
    const found = []
    const visit = (el) => {
      if (isLocked(el)) return
      if (el === slideRoot() || isBackdrop(el)) [...el.children].forEach(visit)
      else if (el.getBoundingClientRect().width && !/^(SCRIPT|STYLE)$/.test(el.tagName) && !el.hasAttribute('data-space')) found.push(el)
    }
    roots().forEach(visit)
    return found
  }

  const LOOK_BOX = ['background-color', 'background-image', 'background-clip', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'opacity']
  const LOOK_TEXT = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'text-align', '-webkit-text-fill-color']
  const words = () => selected.map((el) => el.textContent.trim()).join('\n')
  /** Mindst to ting, der ikke allerede er præcis én gruppe. */
  function groupable() {
    const list = topmost(selected)
    if (list.length < 2 || list.some(isFixed)) return false
    const same = whole(list[0])
    return same.length !== list.length || !list.every((el) => same.includes(el))
  }
  function lock(how) {
    const all = new Set(selected.flatMap((el) => (how === null ? together(el.closest('[data-locked]') ?? el) : together(el))))
    for (const el of all) how === null ? el.removeAttribute('data-locked') : el.setAttribute('data-locked', how)
    changed()
  }

  const commands = {
    delete() {
      topmost(selected).filter((el) => !isLocked(el)).forEach((el) => {
        // Et element i et layout efterlader sin plads tom, så resten ikke hopper.
        const flow = !['absolute', 'fixed'].includes(css(el).position)
        const siblings = [...el.parentElement.children].filter((c) => c !== el)
        const before = siblings.map((c) => c.getBoundingClientRect())
        el.style.display = 'none'
        const jumps = flow && siblings.some((c, i) => {
          const r = c.getBoundingClientRect()
          return Math.abs(r.left - before[i].left) > 1 || Math.abs(r.top - before[i].top) > 1 || Math.abs(r.width - before[i].width) > 1
        })
        el.style.removeProperty('display')
        if (jumps) {
          const b = box(el)
          const space = document.createElement(el.tagName === 'LI' ? 'li' : 'div')
          const s = css(el)
          space.setAttribute('data-space', '')
          space.style.cssText = `visibility:hidden;flex:none;box-sizing:border-box;width:${round(b.w)}px;height:${round(b.h)}px;margin:${s.marginTop} ${s.marginRight} ${s.marginBottom} ${s.marginLeft};padding:0;border:0`
          el.replaceWith(space)
        } else el.remove()
      })
      select([])
      changed()
    },
    duplicate: () => duplicate(),
    group() {
      const list = topmost(selected)
      if (!groupable()) return
      const id = newId()
      // Er du inde i en gruppe, bliver den nye en gruppe i den.
      for (const el of list) {
        const ids = groupsOf(el)
        const depth = ids.findIndex((g) => !opened.has(g))
        ids.splice(depth < 0 ? ids.length : depth, 0, id)
        setGroups(el, ids)
      }
      changed()
    },
    ungroup() {
      const outer = new Set(selected.flatMap((el) => groupsOf(el).find((g) => !opened.has(g)) ?? groupsOf(el).at(-1) ?? []))
      for (const id of outer) members(id).forEach((el) => setGroups(el, groupsOf(el).filter((g) => g !== id)))
      changed()
    },
    /** Låser positionen eller låser op. En gruppe følges altid ad. */
    lock: () => lock(selected.every(isFixed) ? null : 'position'),
    lockAll: () => lock(''),
    unlockAll() {
      document.querySelectorAll('[data-locked]').forEach((el) => inside(el) && el.removeAttribute('data-locked'))
      changed()
    },
    copy() {
      if (selected.length) send('copied', { html: copied(), text: words() })
    },
    cut() {
      commands.copy()
      commands.delete()
    },
    copyLook() {
      const el = selected[0]
      if (!el) return
      const names = [...(isText(el) ? LOOK_TEXT : []), ...(isMedia(el) ? ['border-radius', 'opacity', 'box-shadow'] : LOOK_BOX)]
      send('look', { styles: Object.fromEntries(names.map((n) => [n, n === 'opacity' && el.hasAttribute('data-sf-show') ? '1' : css(el).getPropertyValue(n)])) })
    },
    all: () => select(tops()),
    /** Rykker det, der ligger ud over margenen, ind. */
    tuck() {
      for (const el of outside().filter((e) => !isFixed(e))) {
        free(el)
        keepIn(el)
      }
      changed()
    },
    parent() {
      const el = selected[0]
      if (opened.size) {
        opened.delete([...opened].at(-1))
        return select(el ? whole(el) : [])
      }
      if (selected.length > 1) return select([])
      const up = el?.parentElement
      select(up && inside(up) && up !== slideRoot() && !isBackdrop(up) ? [up] : [])
    },
    crop() {
      const el = selected[0]
      if (cropping) stopCrop()
      else if (el && selected.length === 1) startCrop(el)
    },
    cropReset: () => resetCrop(),
    bullets: () => toggleList('UL'),
    numbers: () => toggleList('OL'),
    textTop: () => setVertical('top'),
    textMiddle: () => setVertical('middle'),
    textBottom: () => setVertical('bottom'),
    text() {
      if (tableOf()) startEditing((cell?.isConnected && tableOf().contains(cell) ? cell : null) ?? tableOf().querySelector('td, th'))
      else if (selected.length === 1 && isCode(selected[0])) send('openCode', { id: selected[0].getAttribute('data-code') })
      else if (selected.length === 1 && isText(selected[0])) startEditing(selected[0])
    },
    front: () => order('front'),
    back: () => order('back'),
    forward: () => order('forward'),
    backward: () => order('backward'),
    alignLeft: () => alignTo('left'),
    alignCenter: () => alignTo('center'),
    alignRight: () => alignTo('right'),
    alignTop: () => alignTo('top'),
    alignMiddle: () => alignTo('middle'),
    alignBottom: () => alignTo('bottom'),
    rowAdd: () => table('rowAdd'),
    rowDelete: () => table('rowDelete'),
    columnAdd: () => table('columnAdd'),
    columnDelete: () => table('columnDelete'),
    distributeX: () => distribute(true),
    distributeY: () => distribute(false),
    left: () => nudge(-1, 0),
    right: () => nudge(1, 0),
    up: () => nudge(0, -1),
    down: () => nudge(0, 1),
  }

  // ---------- Status til panelet ----------

  const NAMES = { image: 'Billede', video: 'Video', audio: 'Lyd', svg: 'Grafik', table: 'Tabel', box: 'Boks' }
  function describe(el) {
    const type = kind(el)
    if (type === 'text') return el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) || 'Tom tekst'
    if (type === 'prototype') return 'Prototype'
    if (type === 'code') return 'Kode'
    if (type === 'chart') return `Diagram: ${(el.getAttribute('aria-label') ?? '').split('. ')[0].slice(0, 32)}`
    if (isSpot(el)) return 'Plads til billede'
    if (type === 'box') {
      const words = (el.innerText ?? el.textContent).trim().replace(/\s+/g, ' ').slice(0, 28)
      return words ? `Boks: ${words}` : 'Form'
    }
    return NAMES[type]
  }
  function layers() {
    const list = []
    const visit = (el, depth) => {
      if (list.length >= 250 || /^(SCRIPT|STYLE|LINK|BR|TEMPLATE)$/.test(el.tagName) || el.hasAttribute('data-space') || css(el).display === 'none') return
      const hidden = el === slideRoot()
      if (!hidden) list.push({ path: pathOf(el), name: describe(el), kind: kind(el), depth, locked: el.hasAttribute('data-locked'), selected: selected.includes(el), coded: !isCode(el) && hasCode(el) })
      if (!isText(el) && !isUnit(el)) [...el.children].forEach((c) => visit(c, hidden ? depth : depth + 1))
    }
    roots().forEach((r) => visit(r, 0))
    return list
  }
  function hex(color) {
    const m = color.match(/^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)$/)
    if (!m || m[4] === '0') return ''
    return '#' + m.slice(1, 4).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')
  }
  function palette() {
    const count = {}
    for (const el of roots().flatMap((r) => [r, ...r.querySelectorAll('*')]).slice(0, 400)) {
      const s = css(el)
      const colors = [hex(s.backgroundColor), hasText(el) ? hex(s.color) : '', px(s.borderTopWidth) ? hex(s.borderTopColor) : '']
      for (const c of colors) if (c) count[c] = (count[c] ?? 0) + 1
    }
    return Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 10)
  }
  /** En farveovergang med to farver kan ændres i panelet. Andre får bare lov at være. */
  function stopsOf(image) {
    const m = image.match(/^linear-gradient\((?:([\d.]+)deg, )?(rgba?\([^)]*\))(?: 0%)?, (rgba?\([^)]*\))(?: 100%)?\)$/)
    return m && hex(m[2]) && hex(m[3]) ? { angle: Math.round(Number(m[1] ?? 180)), from: hex(m[2]), to: hex(m[3]) } : null
  }
  function info() {
    const el = selected[0]
    if (!el) return null
    const s = css(editing && range ? (range.startContainer.nodeType === 1 ? range.startContainer.childNodes[range.startOffset] : range.startContainer)?.parentElement ?? el : el)
    const own = css(el)
    const b = box(el)
    const u = selected.length > 1 ? union(selected) : { left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h }
    return {
      count: selected.length,
      units: units().length,
      kind: selected.every((e) => kind(e) === kind(el)) ? kind(el) : 'mixed',
      hasText: selected.some((e) => !isMedia(e) && e.textContent.trim() !== ''),
      locked: selected.every(isLocked),
      fixed: selected.every(isFixed),
      grouped: selected.some((e) => groupsOf(e).length > 0),
      groupable: groupable(),
      x: Math.round(u.left), y: Math.round(u.top), w: Math.round(u.width), h: Math.round(u.height),
      angle: Math.round((((b.angle % 360) + 540) % 360 - 180) * 10) / 10,
      color: hex(s.webkitTextFillColor || s.color) || hex(s.color),
      fill: hex(own.backgroundColor),
      gradient: own.backgroundImage.includes('gradient'),
      stops: stopsOf(own.backgroundImage),
      tint: el.tagName === 'svg' && /currentColor/i.test(el.outerHTML),
      stroke: round(px(own.strokeWidth)),
      font: s.fontFamily.split(',')[0].replace(/["']/g, ''),
      size: round(px(s.fontSize)),
      weight: Number(s.fontWeight),
      italic: s.fontStyle === 'italic',
      underline: s.textDecorationLine.includes('underline'),
      align: { start: 'left', end: 'right', '-webkit-auto': 'left' }[own.textAlign] ?? own.textAlign,
      line: own.lineHeight === 'normal' ? 1.2 : Math.round((px(own.lineHeight) / px(own.fontSize)) * 100) / 100,
      spacing: round(px(own.letterSpacing)),
      opacity: el.hasAttribute('data-sf-show') ? 100 : Math.round(Number(own.opacity) * 100),
      radius: Math.round(px(own.borderTopLeftRadius)),
      border: round(px(own.borderTopWidth)),
      borderColor: hex(own.borderTopColor),
      shadow: own.boxShadow !== 'none',
      fit: own.objectFit,
      crop: selected.length === 1 && isCrop(el) ? { on: cropping === el, zoom: Math.round((cropRect(el).w / least(cropRect(el), ...inner(el))) * 100) } : null,
      cropable: selected.length === 1 && el.tagName === 'IMG' && !!el.naturalWidth,
      spot: selected.length === 1 && isSpot(el),
      media: /^(VIDEO|AUDIO)$/.test(el.tagName) ? { auto: el.hasAttribute('data-autoplay') || el.hasAttribute('autoplay'), loop: el.hasAttribute('loop'), muted: el.hasAttribute('muted'), controls: el.tagName === 'AUDIO' ? !el.hasAttribute('data-quiet') : el.hasAttribute('controls') } : null,
      list: isList(el) ? el.tagName.toLowerCase() : '',
      listable: selected.every((e) => isText(e) && !isCell(e)),
      vertical: selected.every(roomy) ? vertical(el) : '',
      link: (editing ? linkAt()?.getAttribute('href') : null) ?? (editing && range ? '' : el.getAttribute('data-link') ?? (el.tagName === 'A' ? el.getAttribute('href') : null) ?? ''),
      linkText: !!editing && (!!range || !!linkAt()),
      step: selected.every((e) => stepOf(e) === stepOf(el)) ? stepOf(el) : -1,
      steps: usedSteps().length,
      motion: sfMotion(el),
      parts: selected.length === 1 && sfParts(el).length > 1 ? (el.hasAttribute('data-parts') ? 'on' : 'off') : '',
      chart: isChart(el) ? el.getAttribute('data-chart') : null,
      code: el.getAttribute('data-code') ?? '',
      path: pathOf(el),
      prototype: isPrototype(el) ? { url: el.dataset.prototype, size: el.dataset.size ?? '1440x900' } : null,
    }
  }
  /** Den farve, man ser bag tingene, også når den står på body. */
  function paper(el) {
    for (let p = el ?? document.body; p; p = p.parentElement) if (hex(css(p).backgroundColor)) return hex(css(p).backgroundColor)
    return '#ffffff'
  }
  function refresh() {
    if (cropping && !cropping.isConnected) cropping = uncropped = null
    selected = selected.filter((el) => el.isConnected)
    for (const at of opened) if (typeof at === 'string' ? !members(at).length : !at.isConnected) opened.delete(at)
    draw()
    spellSoon()
    runCodes()
    const back = backgroundTarget()
    send('state', {
      selection: live ? selected.map(pathOf) : [],
      info: info(),
      layers: layers(),
      palette: palette(),
      editing: !!editing,
      background: back && { color: hex(css(back).backgroundColor), image: css(back).backgroundImage !== 'none' },
      paper: paper(back),
      motions: motions(),
      outside: outside().length,
      locks: [...document.querySelectorAll('[data-locked]')].filter(inside).length,
    })
  }

  // ---------- Tastatur og udklipsholder ----------

  addEventListener('keydown', (e) => {
    const command = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    const forward = () => {
      e.preventDefault()
      send('key', { key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey })
    }
    if ((command && ['s', 'o', 'z', 'y', 'f', 'k', 'enter'].includes(key)) || e.key === 'F5') return forward()
    if (command && ['+', '=', '-', '0', '1'].includes(e.key)) return forward()
    if (cropping && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault()
      return stopCrop()
    }
    if (editing) {
      if (e.key === 'Tab' && isCell(editing)) {
        e.preventDefault()
        const holder = editing.closest('table')
        const cells = [...holder.querySelectorAll('td, th')]
        const at = cells.indexOf(editing) + (e.shiftKey ? -1 : 1)
        cell = editing
        stopEditing()
        if (at >= cells.length) table('rowAdd')
        const to = [...holder.querySelectorAll('td, th')][Math.max(0, at)]
        cell = to
        return startEditing(to)
      }
      if (/^(UL|OL)$/.test(editing.tagName)) {
        const li = pointAt()
        if (li && e.key === 'Tab') {
          e.preventDefault()
          return indent(li, e.shiftKey)
        }
        // Enter på et tomt punkt går et trin ud. På yderste trin sker der ikke noget.
        if (li && e.key === 'Enter' && !e.shiftKey && !li.textContent.trim()) {
          e.preventDefault()
          return indent(li, true)
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        stopEditing()
      }
      return
    }
    if (e.key === ' ' && !command) {
      e.preventDefault()
      return setPanning(true)
    }
    const run = (name) => {
      e.preventDefault()
      commands[name]()
    }
    if (command && key === 'c' || command && key === 'x') {
      if (!selected.length) return
      clip = { html: copied(), system: false }
      send('clip', { html: clip.html, system: false })
      if (key === 'x') setTimeout(() => commands.delete(), 60)
      return
    }
    if (command && key === 'v') {
      // Nogle webviews sender ikke paste uden et tekstfelt. Så bruges appens egen kopi.
      pasteTimer = setTimeout(() => clip && send('paste', { html: clip.html }), 120)
      return
    }
    if (command && key === 'd') return run('duplicate')
    if (command && key === 'a') return run('all')
    if (command && key === 'g') return run(e.shiftKey ? 'ungroup' : 'group')
    if (command && key === 'l') return run(e.shiftKey ? 'lockAll' : 'lock')
    if (command && e.key === ']') return run(e.shiftKey ? 'front' : 'forward')
    if (command && e.key === '[') return run(e.shiftKey ? 'back' : 'backward')
    if (!selected.length) return ['ArrowUp', 'ArrowDown'].includes(e.key) ? forward() : undefined
    if (e.key === 'Delete' || e.key === 'Backspace') return run('delete')
    if (e.key === 'Escape') return run('parent')
    if (e.key === 'Enter') return run('text')
    const step = e.shiftKey ? 10 : 1
    if (cropping && e.key.startsWith('Arrow')) {
      e.preventDefault()
      const [x, y] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
      const r = cropRect(cropping)
      setCropRect(cropping, keepCovered({ ...r, x: r.x + x, y: r.y + y }, ...inner(cropping)))
      return changed('nudge')
    }
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (move) {
      e.preventDefault()
      nudge(...move)
    }
  }, true)

  const isCell = (el) => /^(TD|TH)$/.test(el.tagName)
  let pasteTimer = 0
  for (const type of ['beforecopy', 'beforecut', 'beforepaste']) addEventListener(type, (e) => !editing && e.preventDefault(), true)
  const onCopy = (e) => {
    if (editing || !selected.length) return
    e.preventDefault()
    const text = copied()
    e.clipboardData.setData('text/html', text)
    e.clipboardData.setData('text/plain', words())
    clip = { html: text, system: true }
    send('clip', { html: text, system: true })
  }
  addEventListener('copy', onCopy, true)
  addEventListener('cut', onCopy, true)
  /** Sætter det rigtige ind. Giver false, når det er filerne, der skal bruges. */
  function put(rich, plain, files) {
    if (editing && isCell(editing) && grid(plain)) {
      const start = editing
      stopEditing()
      fill(start, grid(plain))
    } else if (editing) document.execCommand('insertText', false, plain)
    else if (rich.includes('data-offstage')) send('paste', { html: rich })
    // Excel lægger også et billede af cellerne med, så tabellen skal komme først.
    else if (grid(plain)) send('table', { rows: grid(plain) })
    else if (files) return false
    else if (plain.trim()) {
      const p = document.createElement('p')
      p.textContent = plain.trim()
      p.style.cssText = 'position:absolute;margin:0;width:900px;white-space:pre-wrap'
      insert(p.outerHTML, false)
    } else send('failed', { message: 'Der var ikke noget i udklipsholderen, som kan sættes ind. Brug Billede eller træk filen ind i stedet.' })
    return true
  }
  addEventListener('paste', (e) => {
    clearTimeout(pasteTimer)
    e.preventDefault()
    const data = e.clipboardData
    if (clip && !clip.system && !editing) return send('paste', { html: clip.html })
    if (!put(data.getData('text/html'), data.getData('text/plain'), data.files.length > 0)) void sendFiles(data.files)
  }, true)
  async function sendFiles(files) {
    for (const file of files) send('file', { name: file.name || 'billede.png', mime: file.type, bytes: await file.arrayBuffer() })
  }
  addEventListener('dragover', (e) => e.preventDefault(), true)
  addEventListener('drop', (e) => {
    e.preventDefault()
    void sendFiles(e.dataTransfer.files)
  }, true)

  // ---------- Beskeder fra appen ----------

  addEventListener('message', (e) => {
    const m = e.data
    if (e.source !== parent || m?.offstage !== 'canvas') return
    if (m.type === 'load') {
      if (m.source !== undefined) source = m.source
      if (m.clip) clip = m.clip
      live = !!m.live
      load(m)
    } else if (m.type === 'peers') {
      peers = m.peers
      draw()
    } else if (m.type === 'scale') {
      scale = m.scale || 1
      draw()
    } else if (m.type === 'command') commands[m.name]?.()
    else if (m.type === 'style') applyStyles(m.styles, m.key)
    else if (m.type === 'insert') insert(m.html, m.edit)
    else if (m.type === 'put') put(m.html, m.plain, false)
    else if (m.type === 'clip') clip = m.clip
    else if (m.type === 'codes') setCodes(m)
    else if (m.type === 'giveCode') giveCode(m)
    else if (m.type === 'codeRestart') {
      const host = selected[0] && hosts.get(selected[0])
      if (host) host.sent = ''
      runCodes()
    }
    else if (m.type === 'insertMany') insertMany(m.html)
    else if (m.type === 'step') setStep(m)
    else if (m.type === 'preview') preview(m.all)
    else if (m.type === 'margin') {
      margin = m.margin ? { x: (m.margin.x * W) / 1920, y: (m.margin.y * W) / 1920 } : null
      refresh()
    }
    else if (m.type === 'threads') {
      threads = m.threads
      draw()
    } else if (m.type === 'comment' && selected[0]) {
      selected[0].setAttribute('data-comments', [...pinsOf(selected[0]), m.id].join(' '))
      changed()
    } else if (m.type === 'findThread') {
      const el = [...document.querySelectorAll('[data-comments]')].find((e) => pinsOf(e).includes(m.id))
      if (el) {
        enter(el)
        select([el])
      }
    }
    else if (m.type === 'media') {
      for (const el of selected.filter((s) => /^(VIDEO|AUDIO)$/.test(s.tagName) && !isLocked(s))) {
        const set = (name, on) => (on ? el.setAttribute(name, '') : el.removeAttribute(name))
        if (m.name === 'auto') { set('autoplay', false); set('data-autoplay', m.on) }
        else if (m.name === 'controls' && el.tagName === 'AUDIO') set('data-quiet', !m.on)
        else if (['loop', 'muted', 'controls'].includes(m.name)) set(m.name, m.on)
      }
      changed()
    }
    else if (m.type === 'link') setLink(String(m.to ?? ''))
    else if (m.type === 'spelling') {
      spelling = !!m.on
      checkSpelling()
    } else if (m.type === 'spelled') {
      const bad = new Set(m.wrong)
      for (const word of m.words) verdicts.set(word, bad.has(word))
      checkSpelling()
    } else if (m.type === 'fixWord') fixWord(String(m.to))
    else if (m.type === 'cropZoom') zoomCrop(m.zoom)
    else if (m.type === 'insertClip') pasteClip(m.html)
    else if (m.type === 'replaceImage' && selected[0]) {
      const el = selected[0]
      if (isSpot(el)) {
        const image = document.createElement('img')
        image.src = m.src
        image.alt = ''
        return fillSpot(el, image)
      }
      const image = isCrop(el) ? el.firstElementChild : el
      image.removeAttribute('srcset')
      image.setAttribute('src', m.src)
      if (isCrop(el)) {
        image.addEventListener('load', () => { refit(el, image); changed() }, { once: true })
        return
      }
      if (css(el).objectFit === 'fill') el.style.objectFit = 'cover'
      changed()
    } else if (m.type === 'chart' && selected[0] && isChart(selected[0])) {
      selected[0].setAttribute('data-chart', m.data)
      selected[0].setAttribute('aria-label', m.label)
      selected[0].innerHTML = m.html
      changed('chart')
    } else if (m.type === 'prototype' && selected[0] && isPrototype(selected[0])) {
      const el = selected[0]
      // Skifter skærmen form, bliver bredden stående.
      if (m.size !== el.getAttribute('data-size')) {
        const [w, h] = m.size.split('x').map(Number)
        el.style.height = `${Math.round((el.clientWidth * h) / w)}px`
      }
      el.setAttribute('data-prototype', m.url)
      el.setAttribute('data-size', m.size)
      if (m.html) el.innerHTML = m.html
      changed()
    } else if (m.type === 'select') {
      if (!m.path) return select([])
      const el = byPath(m.path)
      if (el && !m.add) enter(el)
      if (el) select(m.add ? (selected.includes(el) ? selected.filter((s) => s !== el) : [...selected, el]) : [el])
    } else if (m.type === 'background') {
      const target = backgroundTarget()
      if (!target) return
      setStyle(target, 'background', m.value)
      changed('background')
    } else if (m.type === 'geometry' && selected[0]) {
      const el = selected[0]
      if (selected.length > 1) {
        const u = union(selected)
        return nudge(m.x === undefined ? 0 : m.x - u.left, m.y === undefined ? 0 : m.y - u.top)
      }
      if (isFixed(el)) return
      if (isCrop(el) && (m.w !== undefined || m.h !== undefined)) {
        const now = box(el)
        const s = m.w !== undefined ? m.w / now.w : m.h / now.h
        sizer(el)(now.w * s, now.h * s, 1, 1)
      } else if (m.w !== undefined || m.h !== undefined) sizer(el)(m.w ?? null, m.h ?? null, 1, 1)
      const b = free(el)
      if (m.angle !== undefined) setAngle(el, m.angle)
      const before = el.getBoundingClientRect()
      centerAt(el, m.x === undefined ? b.cx : m.x + b.w / 2, m.y === undefined ? b.cy : m.y + b.h / 2)
      if (m.angle === undefined) keepIn(el, before)
      changed('geometry')
    }
  })

  addEventListener('load', () => {
    document.documentElement.append(host)
    sfReveal(roots())
    lastHtml = html()
    refresh()
    send('ready')
  })
  addEventListener('scroll', () => draw(), { passive: true })
  document.fonts?.ready.then(() => draw())
})()
