(() => {
  const W = 1920
  const H = 1080
  const SCROLL = false
  const STEPS = false
  const OWN = null
  const CODES = null
  /** Kun koden på ét element, når den bliver prøvet i editoren. */
  const ONLY = ''
  const own = OWN && sfOwn(OWN)

  // Slides er isolerede, så navigationstaster sendes op til appen herfra.
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ', 'Home', 'End', 'Escape', 'b', 'B', 'n', 'N', 'p', 'P', '.', 'o', 'O', 'l', 'L', 'z', 'Z', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Enter']
  addEventListener('keydown', (e) => {
    if (own) {
      // Tryk fra Offstage selv går videre til oplægget. Rigtige tryk går til Offstage, ellers ville de bladre to steder.
      if (!e.isTrusted || e.target.closest?.('input, textarea, select, [contenteditable]')) return
      e.stopImmediatePropagation()
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return
    if (e.key !== 'Escape' && e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('button, a, summary, video, audio')) return
    e.preventDefault()
    if (SCROLL && /^Arrow(Up|Down)$/.test(e.key)) return turnPage(e.key === 'ArrowDown' ? 1 : -1)
    parent.postMessage({ offstage: 'key', key: e.key }, '*')
  }, !!OWN)

  // En side, der kan scrolles, følges ad på din skærm og hos publikum.
  const turnPage = (by) => scrollBy({ top: by * innerHeight * 0.8, behavior: 'smooth' })
  if (SCROLL) {
    let followed = 0
    let waiting = false
    const length = () => Math.max(1, document.documentElement.scrollHeight - innerHeight)
    addEventListener('scroll', () => {
      if (waiting || performance.now() - followed < 200) return
      waiting = true
      setTimeout(() => {
        waiting = false
        parent.postMessage({ offstage: 'scroll', at: scrollY / length() }, '*')
      }, 40)
    }, { passive: true })
    addEventListener('message', (e) => {
      if (e.source !== parent) return
      if (e.data?.offstage === 'scroll-to') {
        followed = performance.now()
        scrollTo({ top: e.data.at * length(), behavior: 'instant' })
      } else if (e.data?.offstage === 'scroll-by') turnPage(e.data.by)
    })
  }

  // Et klik på en prototype åbner den i fuld størrelse.
  const prototypes = () => [...document.querySelectorAll('[data-prototype]')]
  addEventListener('click', (e) => {
    const index = prototypes().indexOf(e.target.closest?.('[data-prototype]'))
    if (index < 0) return
    e.preventDefault()
    e.stopPropagation()
    parent.postMessage({ offstage: 'prototype', index }, '*')
  }, true)
  addEventListener('load', () => [...prototypes(), ...document.querySelectorAll('[data-link]')].forEach((el) => { el.style.cursor = 'pointer' }))
  // Et link må ikke åbne siden inde i slidet. Offstage viser den i et vindue eller går til slidet.
  addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-link], a[href]')
    if (!el || e.defaultPrevented) return
    const to = el.getAttribute('data-link') ?? el.getAttribute('href')
    const slide = to.match(/^#slide-([\w-]+)$/)?.[1]
    if (slide || /^https?:\/\//i.test(to)) parent.postMessage({ offstage: 'link', ...(slide ? { slide } : { url: to }) }, '*')
    else if (own || to.startsWith('#')) return
    e.preventDefault()
    e.stopPropagation()
  })
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'prototype-where') return
    const r = prototypes()[e.data.index]?.getBoundingClientRect()
    if (r) parent.postMessage({ offstage: 'prototype-at', rect: [r.left / innerWidth, r.top / innerHeight, r.width / innerWidth, r.height / innerHeight] }, '*')
  })

  // ---------- Lyd og video ----------

  /** Hvem hører lyden? "on" er publikum, "off" er din egen skærm, og "none" er et billede til fx en PDF. */
  let sound = 'on'
  let touched = 0
  let applied = 0
  const clips = () => [...document.querySelectorAll('video, audio')]
  const starts = (el) => (el.hasAttribute('data-autoplay') || el.hasAttribute('autoplay')) && !el.closest('[data-sf-off]')
  function play(el) {
    if (sound === 'none') return
    if (sound === 'off') el.muted = true
    // Må lyden ikke starte af sig selv, er billedet bedre end ingenting.
    el.play().catch(() => { if (el.tagName === 'VIDEO' && visible) { el.muted = true; el.play().catch(() => {}) } })
  }
  function playClips(within = document) {
    for (const el of clips()) if (within.contains(el) && starts(el)) { el.currentTime = 0; play(el) }
  }
  const stopClips = (within = document) => clips().filter((el) => within.contains(el)).forEach((el) => { el.pause(); if (el.readyState) el.currentTime = 0 })
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, (e) => { if (e.isTrusted) touched = performance.now() }, true)
  // Trykker du på afspil på din egen skærm, sker det også hos publikum og omvendt.
  for (const type of ['play', 'pause', 'seeked']) addEventListener(type, (e) => {
    const el = e.target
    if (!visible) return type === 'play' ? el.pause() : undefined
    if (type === 'play' && sound === 'off') el.muted = true
    // Tryk på browserens egne knapper kan ikke altid høres, men de tæller som noget, du selv gjorde.
    const mine = performance.now() - touched < 1500 || navigator.userActivation?.isActive
    if (!mine || performance.now() - applied < 500 || el.ended) return
    parent.postMessage({ offstage: 'clip', index: clips().indexOf(el), playing: !el.paused, at: el.currentTime }, '*')
  }, true)
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'clip-do') return
    const el = clips()[e.data.index]
    if (!el) return
    applied = performance.now()
    if (Math.abs(el.currentTime - e.data.at) > 0.4) el.currentTime = e.data.at
    e.data.playing ? play(el) : el.pause()
  })

  // ---------- Slidet kommer frem ----------

  /** Selve slidet. Kører oplæggets egen kode, ligger de andre slides der også. */
  const root = () => (own && own.part()) || document.body
  const page = document.documentElement
  let playing = []
  let visible = false
  const boxes = CODES && sfCodeBoxes(CODES, root)
  const coded = CODES && (STEPS || ONLY) ? sfCodeElements(CODES, root) : null
  // Næste slide indlæses på forhånd. Dets animationer står stille i begyndelsen, til det vises.
  function show() {
    visible = true
    page.setAttribute('data-sf-shown', '')
    if (ONLY) return coded?.only(ONLY)
    playing.forEach((a) => a.cancel())
    playing = sfAuto(root()).flatMap((el) => sfPlayAll(el, sfMotion(el)))
    boxes?.start()
    coded?.shown()
    playClips()
  }
  function hide() {
    visible = false
    stopClips()
    // Koden kan have sat hvad som helst i gang, så slidet begynder helt forfra.
    if (coded?.used()) return location.reload()
    page.removeAttribute('data-sf-shown')
    playing.forEach((a) => a.cancel())
    playing = []
    boxes?.stop()
    const still = document.createElement('style')
    still.textContent = '*,*::before,*::after{animation:none!important}'
    document.head.append(still)
    void page.offsetWidth
    getComputedStyle(root()).animationName
    still.remove()
  }

  // ---------- Ét klik ad gangen ----------

  let steps = []
  let loops = new Map()
  let ownShown = 0
  let waiting = null
  let begun = false
  async function begin() {
    if (own) await own.arrive()
    if (ONLY && coded) for (const id of Object.keys(CODES.codes)) if (id !== ONLY) CODES.codes[id] = { ...CODES.codes[id], css: '', js: '' }
    coded?.prepare()
    boxes?.rest()
    if (own && STEPS) {
      const shown = visible
      hide()
      visible = shown
    }
    if (STEPS) {
      steps = sfSteps(root())
      reveal(0, false)
    } else show()
    page.setAttribute('data-sf-ready', '')
    begun = true
    if (waiting) take(waiting)
    if (visible) show()
  }
  function take({ step, animate }) {
    const inside = own ? Math.min(OWN.steps, step) : 0
    for (; ownShown < inside; ownShown++) own.forward()
    for (; ownShown > inside; ownShown--) own.back()
    reveal(step - inside, animate)
  }
  addEventListener('load', () => void (OWN?.probe ? own.explore().then((found) => parent.postMessage({ offstage: 'explored', ...found }, '*')) : begin()))
  addEventListener('message', (e) => {
    if (e.source !== parent) return
    const type = e.data?.offstage
    if (e.data?.sound) sound = e.data.sound
    if (type === 'show') begun ? show() : (visible = true)
    else if (type === 'hide') begun ? hide() : (visible = false)
    else if (type === 'step' && STEPS) begun ? take(e.data) : (waiting = e.data)
  })
  function reveal(count, animate) {
    steps.forEach((step, i) => step.forEach(({ el, of, effect }) => {
      if (effect === 'code') {
        // Elementet kan ses hele tiden. Kun koden venter på klikket.
        if (loops.has(el) === i < count) return
        i < count ? loops.set(el, []) : loops.delete(el)
        return coded?.step(el, i < count)
      }
      if (i >= count) {
        loops.get(el)?.forEach((a) => a.cancel())
        loops.delete(el)
        el.setAttribute('data-sf-off', '')
        stopClips(el)
        return boxes?.stop(el)
      }
      if (!el.hasAttribute('data-sf-off')) return
      el.removeAttribute('data-sf-off')
      const motion = sfMotion(of, effect)
      loops.set(el, sfPlay(el, animate ? motion : { ...motion, effect: 'none', wait: 0 }))
      if (visible) boxes?.start(el)
      if (visible && animate) playClips(el)
      if (visible) coded?.shown(el)
    }))
  }

  // ---------- Glid: elementer flytter sig fra deres plads på forrige slide ----------

  addEventListener('message', (e) => {
    if (e.source !== parent) return
    if (e.data?.offstage === 'pieces') parent.postMessage({ offstage: 'pieces', pieces: pieces().map(({ el, ...p }) => p) }, '*')
    if (e.data?.offstage === 'morph' && Array.isArray(e.data.from)) morph(e.data.from)
  })
  const hasOwn = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
  const num = (value) => parseFloat(value) || 0
  function angleOf(el) {
    let sum = 0
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p)
      sum += s.rotate && s.rotate !== 'none' ? num(s.rotate) : 0
      const m = s.transform.match(/^matrix\((.+)\)$/)?.[1].split(',').map(Number)
      if (m) sum += (Math.atan2(m[1], m[0]) * 180) / Math.PI
    }
    return sum
  }
  /** Alt, der kan ses for sig: tekster, billeder, diagrammer og farvede bokse. */
  function pieces() {
    const found = []
    const visit = (el, path) => {
      if (/^(SCRIPT|STYLE|LINK|TEMPLATE|BR)$/.test(el.tagName) || el.hasAttribute('data-sf-off') || found.length > 400) return
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      if (s.display === 'none') return
      const media = /^(IMG|PICTURE|VIDEO|AUDIO|CANVAS|IFRAME|svg)$/.test(el.tagName) || el.hasAttribute('data-crop') || el.hasAttribute('data-chart') || el.hasAttribute('data-prototype') || el.hasAttribute('data-code-box')
      const text = !media && hasOwn(el)
      const colored = s.backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(s.backgroundColor) || num(s.borderTopWidth)
      const backdrop = r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95
      if (r.width && r.height && s.visibility !== 'hidden' && s.display !== 'inline' && !backdrop && (media || text || colored)) {
        let c = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        const box = c
        if (text) {
          const range = document.createRange()
          range.selectNodeContents(el)
          const t = range.getBoundingClientRect()
          c = { x: t.left + t.width / 2, y: t.top + t.height / 2 }
        }
        found.push({
          el, path, tag: el.tagName, kind: media ? 'media' : text ? 'text' : 'box', ...c, bx: box.x, by: box.y,
          w: el.offsetWidth || r.width, h: el.offsetHeight || r.height, angle: angleOf(el), size: num(s.fontSize),
          text: text ? el.textContent.trim().replace(/\s+/g, ' ') : '', source: (el.hasAttribute('data-crop') ? el.firstElementChild : el)?.getAttribute('src') ?? el.getAttribute('data-prototype') ?? el.getAttribute('data-code') ?? '', chart: chartKey(el),
          plain: !el.textContent.trim() && !el.children.length, color: s.color, background: s.backgroundColor, radius: s.borderRadius,
        })
      }
      if (!media && !text) [...el.children].forEach((child, i) => visit(child, `${path}.${i}`))
    }
    ;(own ? [root()] : [...document.body.children]).forEach((child, i) => visit(child, String(i)))
    return found
  }
  function chartKey(el) {
    try {
      const c = JSON.parse(el.getAttribute('data-chart'))
      return c ? `${c.set}/${c.key}` : ''
    } catch { return '' }
  }
  function morph(from) {
    const here = pieces()
    const used = new Set()
    const pairs = new Map()
    const same = [
      (a, b) => a.kind === 'text' && b.kind === 'text' && a.text === b.text,
      (a, b) => a.source && a.source === b.source,
      (a, b) => a.chart && a.chart === b.chart,
      (a, b) => a.kind !== 'text' && !a.source && !a.chart && !b.source && !b.chart && a.kind === b.kind && a.tag === b.tag && a.path === b.path,
      (a, b) => a.kind === 'box' && b.kind === 'box' && a.background === b.background && a.radius === b.radius && a.plain === b.plain,
    ]
    for (const rule of same) for (const b of here) {
      if (pairs.has(b)) continue
      const i = from.findIndex((a, j) => !used.has(j) && rule(a, b))
      if (i < 0) continue
      used.add(i)
      pairs.set(b, from[i])
    }
    // Først når det nye slide helt dækker det gamle, begynder tingene at flytte sig.
    const timing = { duration: 700, delay: 120, easing: 'cubic-bezier(.45,0,.15,1)', fill: 'backwards' }
    const busy = []
    for (const b of here) {
      // Ligger det i noget, der allerede bevæger sig, følger det med.
      if (busy.some((el) => el.contains(b.el))) continue
      for (const running of b.el.getAnimations()) {
        try { running.finish() } catch { /* uendelige animationer kører videre */ }
      }
      const a = pairs.get(b)
      if (!a) {
        busy.push(b.el)
        b.el.animate([{ opacity: 0 }, {}], { duration: 420, delay: 360, easing: 'ease-out', fill: 'backwards' })
        continue
      }
      const text = b.kind === 'text'
      const free = b.kind === 'media' || b.plain
      const [sx, sy] = text ? [a.size / b.size, a.size / b.size] : free ? [a.w / b.w, a.h / b.h] : [1, 1]
      const [dx, dy] = [a.x - b.bx - sx * (b.x - b.bx), a.y - b.by - sy * (b.y - b.by)]
      const turn = ((((a.angle - b.angle) % 360) + 540) % 360) - 180
      const start = {}
      const base = getComputedStyle(b.el)
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        const [x = '0px', y = '0px'] = base.translate === 'none' || !base.translate ? [] : base.translate.split(' ')
        start.translate = `calc(${x} + ${dx}px) calc(${y} + ${dy}px)`
      }
      if (Math.abs(sx - 1) > 0.005 || Math.abs(sy - 1) > 0.005) start.scale = `${sx} ${sy}`
      if (Math.abs(turn) > 0.1) start.rotate = `${(base.rotate === 'none' ? 0 : num(base.rotate)) + turn}deg`
      if (Object.keys(start).length) busy.push(b.el)
      if (text && a.color !== b.color) start.color = a.color
      if (b.kind === 'box' && a.background !== b.background) start.backgroundColor = a.background
      if (b.kind === 'box' && a.radius !== b.radius) start.borderRadius = a.radius
      if (Object.keys(start).length) b.el.animate([start, {}], timing)
    }
  }

  // Finder det, en AI ikke selv kan se i koden: tekst uden for slidet, overlap, lav kontrast.
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'measure') return
    for (const a of [playing, ...loops.values()].flat()) if (a.effect.getTiming().iterations === Infinity) a.cancel()
    for (const a of document.getAnimations()) {
      try { a.finish() } catch { /* uendelige animationer har ingen slutning */ }
    }
    const answer = { offstage: 'measured', problems: problems().slice(0, 25), layout: layout() }
    if (!e.data.split) return parent.postMessage(answer, '*')
    const boxes = splitText()
    setTimeout(() => parent.postMessage({ ...answer, boxes }, '*'), 90)
  })
  /** Til PowerPoint: teksten tages ud som felter og gøres usynlig på slidet, så resten kan blive et billede. */
  const linkOf = (el) => el.closest('a')?.href ?? el.closest('[data-link]')?.getAttribute('data-link') ?? ''
  function splitText() {
    const boxes = []
    const solid = (value) => {
      const [r, g, b, a = 1] = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]
      return { color: `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`, alpha: a }
    }
    const hide = []
    const take = (el) => {
      const s = getComputedStyle(el)
      const range = document.createRange()
      range.selectNodeContents(el)
      const lines = [...range.getClientRects()].filter((r) => r.width > 0.5)
      if (!lines.length) return
      let faint = 1
      for (let p = el; p; p = p.parentElement) faint *= Number(getComputedStyle(p).opacity)
      const runs = []
      const walk = (node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === 3) {
            const c = getComputedStyle(child.parentElement)
            const { color, alpha } = solid(c.webkitTextFillColor || c.color)
            // Tekst med farveovergang eller usynlig fyld bliver på billedet.
            if (alpha < 0.05 || /text/.test(c.webkitBackgroundClip || c.backgroundClip || '')) continue
            const keep = c.whiteSpace.startsWith('pre')
            let text = keep ? child.data : child.data.replace(/\s+/g, ' ')
            if (!runs.length || runs.at(-1).break || /\s$/.test(runs.at(-1).text)) text = keep ? text : text.trimStart()
            if (c.textTransform === 'uppercase') text = text.toUpperCase()
            if (!text) continue
            const family = c.fontFamily.split(',')[0].replace(/["']/g, '').trim()
            const run = {
              size: num(c.fontSize), bold: Number(c.fontWeight) >= 600, italic: c.fontStyle !== 'normal', underline: c.textDecorationLine.includes('underline'),
              color, alpha: alpha * faint, font: /^(system-ui|sans-serif|ui-|-apple|BlinkMac)/.test(family) ? 'Arial' : family === 'serif' ? 'Georgia' : family === 'monospace' ? 'Courier New' : family,
              spacing: num(c.letterSpacing), href: /^(https?|mailto):/.test(linkOf(child.parentElement)) ? linkOf(child.parentElement) : '',
            }
            text.split(keep ? '\n' : /$^/).forEach((part, i) => {
              if (i) runs.push({ break: true, text: '' })
              runs.push({ ...run, text: part })
            })
            hide.push(child)
          } else if (child.nodeType === 1 && !/^(SCRIPT|STYLE|svg|IMG|VIDEO|AUDIO)$/.test(child.tagName)) {
            if (child.tagName === 'BR') runs.push({ break: true, text: '' })
            else {
              const block = !getComputedStyle(child).display.startsWith('inline')
              if (block && runs.length && !runs.at(-1).break) runs.push({ break: true, text: '' })
              walk(child)
              if (block && runs.length && !runs.at(-1).break) runs.push({ break: true, text: '' })
            }
          }
        }
      }
      walk(el)
      while (runs.length && (runs.at(-1).break || !runs.at(-1).text.trim())) runs.pop()
      if (!runs.some((r) => r.text?.trim())) return
      const first = lines[0]
      const angle = angleOf(el)
      const line = s.lineHeight !== 'normal' ? num(s.lineHeight) : Math.abs(angle) > 0.1 ? num(s.fontSize) * 1.2 : first.height
      const rows = new Set(lines.map((r) => Math.round(r.bottom / Math.max(4, line * 0.6)))).size
      const single = rows === 1 && !runs.some((r) => r.break)
      const align = { start: 'left', end: 'right', '-webkit-center': 'center' }[s.textAlign] ?? s.textAlign
      const all = range.getBoundingClientRect()
      const outer = el.getBoundingClientRect()
      const box = { runs, line, align, single, angle: Math.round(angle * 10) / 10 }
      if (Math.abs(angle) > 0.1) {
        // Et drejet felt måles, som om det stod lige, og drejes om sin midte.
        const [w, h] = [el.offsetWidth, el.offsetHeight]
        const pad = [num(s.paddingLeft), num(s.paddingRight), num(s.paddingTop)]
        return boxes.push({ ...box, single: false, x: outer.left + outer.width / 2 - w / 2 + pad[0], y: outer.top + outer.height / 2 - h / 2 + pad[2], w: Math.max(4, w - pad[0] - pad[1]), h: h - pad[2] * 2 })
      }
      const wide = { x: outer.left + num(s.paddingLeft) + num(s.borderLeftWidth), w: outer.width - num(s.paddingLeft) - num(s.paddingRight) - num(s.borderLeftWidth) - num(s.borderRightWidth) }
      const across = single || s.display.includes('flex') || s.display.includes('grid') || s.display.startsWith('inline') ? { x: all.left, w: all.width } : wide
      boxes.push({ ...box, ...across, y: all.top - (line - first.height) / 2, h: Math.max(line, all.height + line - first.height) })
    }
    const visit = (el) => {
      if (/^(SCRIPT|STYLE|TEMPLATE|svg|IMG|VIDEO|AUDIO|CANVAS|IFRAME)$/.test(el.tagName) || el.hasAttribute('data-chart') || el.hasAttribute('data-prototype')) return
      if (getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') return
      if (hasOwn(el)) {
        if (el.checkVisibility?.({ opacityProperty: true }) !== false) take(el)
      } else [...el.children].forEach(visit)
    }
    visit(root())
    for (const node of hide) {
      // Et element uden regler i CSS'en, så listens punkttegn og resten bliver stående.
      const cover = document.createElement('sf-text')
      cover.style.cssText = 'color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important'
      node.replaceWith(cover)
      cover.append(node)
      for (let p = cover.parentElement; p && getComputedStyle(p).display === 'inline'; p = p.parentElement) p.style.setProperty('text-decoration-color', 'transparent', 'important')
    }
    return boxes
  }

  // Hvor ordene står, så en PDF kan søges i.
  function layout() {
    const texts = []
    const canvas = document.createElement('canvas').getContext('2d')
    const walker = document.createTreeWalker(root(), NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode() && texts.length < 3000) {
      const node = walker.currentNode
      const el = node.parentElement
      if (!node.data.trim() || /^(SCRIPT|STYLE)$/.test(el.tagName) || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue
      const style = getComputedStyle(el)
      canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const size = parseFloat(style.fontSize)
      let line = null
      for (const word of node.data.matchAll(/\S+/g)) {
        range.setStart(node, word.index)
        range.setEnd(node, word.index + word[0].length)
        const r = range.getBoundingClientRect()
        if (!r.width || r.bottom < 0 || r.top > innerHeight) continue
        if (line && Math.abs(line.top - r.top) < size / 2) {
          line.text += ` ${word[0]}`
          line.w = r.right - line.x
        } else {
          const m = canvas.measureText(word[0])
          const up = m.fontBoundingBoxAscent || size * 0.8
          const down = m.fontBoundingBoxDescent || size * 0.2
          line = { text: word[0], x: r.left, top: r.top, y: r.top + (r.height - up - down) / 2 + up, w: r.width, size }
          texts.push(line)
        }
      }
    }
    const links = [...document.querySelectorAll('a[href], [data-prototype], [data-link]')].slice(0, 200).map((a) => {
      const r = a.getBoundingClientRect()
      return { url: a.dataset.prototype ?? a.dataset.link ?? (/^#slide-/.test(a.getAttribute('href')) ? a.getAttribute('href') : a.href), x: r.left, y: r.top, w: r.width, h: r.height }
    }).filter((l) => l.w && l.h)
    return { texts: texts.map(({ top, ...t }) => t), links }
  }
  function problems() {
    const found = []
    const name = (el) => `"${(el.innerText ?? el.textContent).trim().replace(/\s+/g, ' ').slice(0, 50)}"`
    const texts = [...root().querySelectorAll('*')].filter((el) => {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && !/^(SCRIPT|STYLE)$/.test(el.tagName)
        && r.width && r.height && s.visibility !== 'hidden' && el.checkVisibility?.({ opacityProperty: true }) !== false
    })
    const boxes = texts.map((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      // Linjen er højere end bogstaverne, og det giver falske overlap ved store tal.
      const r = range.getBoundingClientRect()
      const air = Math.min(r.height / 4, parseFloat(getComputedStyle(el).fontSize) * 0.2)
      return { left: r.left, right: r.right, top: r.top + air, bottom: r.bottom - air, width: r.width, height: r.height - 2 * air }
    })
    texts.forEach((el, i) => {
      const r = boxes[i]
      const s = getComputedStyle(el)
      const out = [r.left < -2 && 'left', r.top < -2 && 'top', r.right > W + 2 && 'right', !SCROLL && r.bottom > H + 2 && 'bottom'].filter(Boolean)
      if (out.length) found.push(`Outside the slide (${out.join(', ')}): ${name(el)}`)
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const c = getComputedStyle(p)
        const b = p.getBoundingClientRect()
        if (p.closest('[data-chart]')) continue
        if (p.tagName !== 'SECTION' && /hidden|clip/.test(c.overflow) && (r.bottom > b.bottom + 3 || r.right > b.right + 3)) {
          found.push(`Clipped by its box: ${name(el)}`)
          break
        }
      }
      // Regnet om til, hvad det svarer til på et slide i fuld størrelse.
      const size = (parseFloat(s.fontSize) * 1920) / W
      if (size < 22) found.push(`Small text (${Math.round(size)} px): ${name(el)}`)
      const ratio = contrast(el, s)
      if (ratio && ratio < (size >= 32 ? 3 : 4.5)) found.push(`Low contrast (${ratio.toFixed(1)}:1): ${name(el)}`)
      for (let j = i + 1; j < texts.length; j++) {
        if (el.contains(texts[j]) || texts[j].contains(el)) continue
        const q = boxes[j]
        const w = Math.min(r.right, q.right) - Math.max(r.left, q.left)
        const h = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)
        if (w > 4 && h > 4 && w * h > 0.12 * Math.min(r.width * r.height, q.width * q.height)) found.push(`Overlapping text: ${name(el)} and ${name(texts[j])}`)
      }
    })
    for (const img of document.images) if (img.complete && !img.naturalWidth) found.push(`Image not found: ${(img.getAttribute('src') ?? '').slice(0, 80)}`)
    return [...new Set(found)]
  }
  function contrast(el, style) {
    const parse = (c) => c.match(/[\d.]+/g)?.map(Number) ?? []
    const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const front = parse(style.webkitTextFillColor || style.color)
    if (front[3] !== undefined && front[3] < 0.9) return null
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p)
      // Over billeder, farveovergange og gennemsigtige flader kan det ikke regnes ud.
      if (s.backgroundImage !== 'none' || Number(s.opacity) < 1) return null
      const back = parse(s.backgroundColor)
      if (back[3] === 0) continue
      if (back[3] !== undefined && back[3] < 1) return null
      const [a, b] = [light(front), light(back)].sort((x, y) => y - x)
      return (a + 0.05) / (b + 0.05)
    }
    return null
  }

  // Går et af slidets scripts i stykker, når det måske aldrig at tone indholdet frem.
  let broken = false
  addEventListener('error', (e) => { if (e.message) broken = true })
  addEventListener('load', () => setTimeout(() => {
    if (!broken || own) return
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-sf-off]')) continue
      if (Number(getComputedStyle(el).opacity) < 0.05 && el.textContent.trim()) el.style.setProperty('opacity', '1', 'important')
    }
  }, 700))

  // Mange HTML-decks skjuler alle slides undtagen det aktive. Her er der kun ét, så vis det.
  addEventListener('load', () => setTimeout(() => {
    const slide = document.querySelector('section, .slide')
    if (!slide || own) return
    const style = getComputedStyle(slide)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      slide.classList.add('active', 'present', 'visible', 'current')
      if (getComputedStyle(slide).display === 'none') slide.style.display = 'block'
    }
  }, 60))
})()
