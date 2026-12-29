(() => {
  const W = 1920
  const H = 1080
  const SCROLL = false

  // Slides er isolerede, så navigationstaster sendes op til appen herfra.
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ', 'Home', 'End', 'Escape', 'b', 'B', 'n', 'N', 'p', 'P', '.']
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return
    if (e.key !== 'Escape' && e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (e.key === ' ' && e.target.closest?.('button, a, summary, video')) return
    e.preventDefault()
    if (SCROLL && /^Arrow(Up|Down)$/.test(e.key)) return page(e.key === 'ArrowDown' ? 1 : -1)
    parent.postMessage({ offstage: 'key', key: e.key }, '*')
  })

  // En side, der kan scrolles, følges ad på din skærm og hos publikum.
  const page = (by) => scrollBy({ top: by * innerHeight * 0.8, behavior: 'smooth' })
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
      } else if (e.data?.offstage === 'scroll-by') page(e.data.by)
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
  addEventListener('load', () => prototypes().forEach((el) => { el.style.cursor = 'pointer' }))
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'prototype-where') return
    const r = prototypes()[e.data.index]?.getBoundingClientRect()
    if (r) parent.postMessage({ offstage: 'prototype-at', rect: [r.left / innerWidth, r.top / innerHeight, r.width / innerWidth, r.height / innerHeight] }, '*')
  })

  // Næste slide indlæses på forhånd. Start CSS-animationerne forfra, når det vises.
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'show') return
    for (const a of document.getAnimations()) {
      a.cancel()
      a.play()
    }
  })

  // Finder det, en AI ikke selv kan se i koden: tekst uden for slidet, overlap, lav kontrast.
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'measure') return
    for (const a of document.getAnimations()) {
      try { a.finish() } catch { /* uendelige animationer har ingen slutning */ }
    }
    parent.postMessage({ offstage: 'measured', problems: problems().slice(0, 25), layout: layout() }, '*')
  })
  // Hvor ordene står, så en PDF kan søges i.
  function layout() {
    const texts = []
    const canvas = document.createElement('canvas').getContext('2d')
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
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
    const links = [...document.querySelectorAll('a[href], [data-prototype]')].slice(0, 200).map((a) => {
      const r = a.getBoundingClientRect()
      return { url: a.dataset.prototype ?? a.href, x: r.left, y: r.top, w: r.width, h: r.height }
    }).filter((l) => l.w && l.h)
    return { texts: texts.map(({ top, ...t }) => t), links }
  }
  function problems() {
    const found = []
    const name = (el) => `"${(el.innerText ?? el.textContent).trim().replace(/\s+/g, ' ').slice(0, 50)}"`
    const texts = [...document.body.querySelectorAll('*')].filter((el) => {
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
    if (!broken) return
    for (const el of document.body.querySelectorAll('*')) {
      if (Number(getComputedStyle(el).opacity) < 0.05 && el.textContent.trim()) el.style.setProperty('opacity', '1', 'important')
    }
  }, 700))

  // Mange HTML-decks skjuler alle slides undtagen det aktive. Her er der kun ét, så vis det.
  addEventListener('load', () => setTimeout(() => {
    const slide = document.querySelector('section, .slide')
    if (!slide) return
    const style = getComputedStyle(slide)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      slide.classList.add('active', 'present', 'visible', 'current')
      if (getComputedStyle(slide).display === 'none') slide.style.display = 'block'
    }
  }, 60))
})()
