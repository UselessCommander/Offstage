/**
 * Bunden, der er ens på alle slides: tekst, dato og slidets nummer. Den bliver lavet her og ligger uden for slidets HTML,
 * så den hverken kan rettes ved et uheld eller blive gemt med slidet.
 */
export function sfFoot(first, W, editing) {
  let foot = first
  let bar = null
  const k = W / 1920
  const light = (color) => {
    const m = color.match(/[\d.]+/g)?.map(Number)
    if (!m || m.length < 3 || (m[3] ?? 1) < 0.5) return null
    return (m[0] * 0.299 + m[1] * 0.587 + m[2] * 0.114) / 255
  }
  /** Lys tekst på en mørk baggrund og omvendt. Over et billede bruges slidets egen tekstfarve. */
  function tone(el) {
    const r = el.getBoundingClientRect()
    const under = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).concat(document.body, document.documentElement)
    for (const at of under) {
      if (at === bar || bar.contains(at)) continue
      const s = getComputedStyle(at)
      const found = s.backgroundImage.includes('gradient') ? light(s.backgroundImage.match(/rgba?\([^)]*\)/)?.[0] ?? '') : s.backgroundImage !== 'none' || at.tagName === 'IMG' ? -1 : light(s.backgroundColor)
      if (found === -1) return (light(getComputedStyle(document.body).color) ?? 0) > 0.5
      if (found !== null) return found < 0.5
    }
    return false
  }
  function paint() {
    if (!bar) return
    for (const el of bar.children) if (el.textContent) el.style.color = tone(el) ? 'rgb(255 255 255 / .78)' : 'rgb(20 24 26 / .66)'
  }
  function draw() {
    bar?.remove()
    bar = null
    if (!foot) return
    bar = document.createElement('div')
    const root = document.querySelector('section, .slide') ?? document.body
    bar.style.cssText = `all:initial;position:fixed;left:${60 * k}px;right:${60 * k}px;bottom:${34 * k}px;display:grid;grid-template-columns:1fr auto 1fr;gap:${40 * k}px;align-items:end;pointer-events:none;z-index:2147483000;font:400 ${24 * k}px/1.3 sans-serif`
    bar.style.fontFamily = getComputedStyle(root).fontFamily
    const day = foot.date ? new Date().toLocaleDateString('da-DK', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
    ;[[foot.text, 'left'], [day, 'center'], [foot.number ? String(foot.number) : '', 'right']].forEach(([text, align]) => {
      const el = document.createElement('div')
      el.textContent = text
      el.style.cssText = `text-align:${align};justify-self:${{ left: 'start', center: 'center', right: 'end' }[align]};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:${800 * k}px`
      bar.append(el)
    })
    document.documentElement.append(bar)
    paint()
  }
  addEventListener('load', () => {
    draw()
    // Animationer kan have skiftet baggrunden imens.
    setTimeout(paint, 700)
    if (!editing) return
    let waiting = 0
    new MutationObserver(() => { waiting ||= setTimeout(() => { waiting = 0; paint() }, 250) }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  })
  if (editing) addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.offstage !== 'canvas' || e.data.type !== 'foot') return
    foot = e.data.foot
    draw()
  })
}
