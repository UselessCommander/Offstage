(() => {
  // Slides er isolerede, så navigationstaster sendes op til appen herfra.
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ', 'Home', 'End', 'Escape', 'b', 'B', 'n', 'N', '.']
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return
    if (e.key !== 'Escape' && e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (e.key === ' ' && e.target.closest?.('button, a, summary, video')) return
    e.preventDefault()
    parent.postMessage({ offstage: 'key', key: e.key }, '*')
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
    parent.postMessage({ offstage: 'measured', problems: problems().slice(0, 25) }, '*')
  })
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
      const out = [r.left < -2 && 'left', r.top < -2 && 'top', r.right > 1922 && 'right', r.bottom > 1082 && 'bottom'].filter(Boolean)
      if (out.length) found.push(`Outside the slide (${out.join(', ')}): ${name(el)}`)
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const c = getComputedStyle(p)
        const b = p.getBoundingClientRect()
        if (p.tagName !== 'SECTION' && /hidden|clip/.test(c.overflow) && (r.bottom > b.bottom + 3 || r.right > b.right + 3)) {
          found.push(`Clipped by its box: ${name(el)}`)
          break
        }
      }
      const size = parseFloat(s.fontSize)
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
