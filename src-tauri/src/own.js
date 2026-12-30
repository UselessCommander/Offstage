// Et importeret oplæg har tit sin egen kode, der viser slides, sætter klasser på og tegner. Den får lov at køre i hele
// det oprindelige dokument, og Offstage bladrer frem til det rigtige slide med de samme taster, som en bruger ville trykke på.
function sfOwn({ at, key, presses, probe }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const parts = () => [...document.querySelectorAll('[data-sf-part]')]
  const part = (n = at) => document.querySelector(`[data-sf-part="${n}"]`)

  // Bløde rul ville gøre det langsomt og usikkert at nå frem.
  for (const [owner, name] of [[Element.prototype, 'scrollTo'], [Element.prototype, 'scrollBy'], [Element.prototype, 'scroll'], [Element.prototype, 'scrollIntoView'], [window, 'scrollTo'], [window, 'scrollBy'], [window, 'scroll']]) {
    const original = owner[name]
    owner[name] = function (...args) {
      if (args[0] && typeof args[0] === 'object') args[0] = { ...args[0], behavior: 'instant' }
      return original.apply(this ?? window, args)
    }
  }

  /** Det slide, der ligger øverst på skærmen lige nu. */
  function current() {
    const votes = {}
    for (const x of [0.2, 0.5, 0.8]) for (const y of [0.2, 0.5, 0.8]) {
      const n = document.elementsFromPoint(innerWidth * x, innerHeight * y).map((el) => el.closest('[data-sf-part]')).find(Boolean)?.getAttribute('data-sf-part')
      if (n) votes[n] = (votes[n] ?? 0) + 1
    }
    const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0]
    return best === undefined ? -1 : Number(best)
  }
  /** Venter, til slidet er på plads, og overgange mellem slides er færdige. */
  async function settle(least = 60, most = 1800) {
    const end = performance.now() + most
    await sleep(least)
    let last = ''
    while (performance.now() < end) {
      const moving = document.getAnimations().some((a) => 'transitionProperty' in a && a.playState === 'running' && a.effect?.target && parts().some((p) => a.effect.target.contains(p)))
      const n = current()
      const r = part(n)?.getBoundingClientRect()
      const now = `${n} ${r?.left} ${r?.top}`
      if (!moving && now === last) return n
      last = now
      await sleep(45)
    }
    return current()
  }

  const CODES = { ' ': ['Space', 32], ArrowRight: ['ArrowRight', 39], ArrowLeft: ['ArrowLeft', 37], ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38], PageDown: ['PageDown', 34], PageUp: ['PageUp', 33] }
  const BACK = { ArrowRight: 'ArrowLeft', PageDown: 'PageUp', ArrowDown: 'ArrowUp', ' ': 'ArrowLeft' }
  function press(name) {
    const [code, number] = CODES[name]
    const target = document.activeElement?.isConnected ? document.activeElement : document.body
    for (const type of ['keydown', 'keyup']) {
      const e = new KeyboardEvent(type, { key: name, code, bubbles: true, cancelable: true })
      for (const p of ['keyCode', 'which']) Object.defineProperty(e, p, { get: () => number })
      target.dispatchEvent(e)
    }
  }

  async function arrive() {
    for (let i = 0; i < presses; i++) press(key)
    if (!key || (await settle()) === at) return
    // Nogle oplæg tager kun imod ét tryk ad gangen.
    for (let i = 0; i < presses * 2 + 2; i++) {
      if (current() === at) return
      press(key)
      if ((await settle()) === at) return
    }
  }

  // ---------- Import: find ud af, hvordan oplægget bladrer ----------

  const looks = () => {
    const p = part(current())
    return p ? `${document.body.className}|${p.className}|${p.innerHTML.replace(/ style="[^"]*"/g, '')}` : ''
  }
  function clean(n) {
    const p = part(n)
    const copy = p.cloneNode(true)
    copy.removeAttribute('data-sf-part')
    const canvases = [...p.querySelectorAll('canvas')].map((c) => {
      try { return c.clientWidth && c.width ? c.toDataURL() : '' } catch { return '' }
    })
    return { html: copy.outerHTML, text: copy.textContent.replace(/\s+/g, ' ').length, names: [...p.classList], canvases }
  }
  async function explore() {
    const began = performance.now()
    const found = new Map()
    let n = 0
    let used = ''
    await sleep(500)
    let now = await settle()
    const enter = async () => {
      await sleep(260)
      found.set(now, { at: now, presses: n, steps: 0, ...clean(now) })
    }
    if (now < 0) return { key: '', slides: [] }
    await enter()
    // Et ur eller lignende, der ændrer sig af sig selv, må ikke ligne et klik.
    const quiet = looks()
    await sleep(320)
    const restless = looks() !== quiet
    for (const name of ['ArrowRight', 'PageDown', ' ', 'ArrowDown']) {
      if (used) break
      const before = looks()
      press(name)
      const next = await settle(150)
      if (next === now && (restless || looks() === before)) continue
      used = name
      n = 1
      if (next === now) found.get(now).steps++
      else { now = next; if (now >= 0) await enter() }
    }
    let idle = 0
    while (used && n < 600 && found.size <= parts().length && performance.now() - began < 45000) {
      const before = looks()
      press(used)
      n++
      const next = await settle(150)
      if (next !== now) {
        // Begynder oplægget forfra, er det set til ende.
        if (found.has(next) || next < 0) break
        now = next
        idle = 0
        await enter()
      } else if (!restless && looks() !== before) {
        if (++found.get(now).steps > 60) break
      } else if (++idle > 1) break
    }
    return { key: used, slides: [...found.values()] }
  }

  // Et klik på en knap i oplægget kan bladre det. Så skal Offstage følge med.
  if (!probe) {
    let moving = false
    addEventListener('click', async (e) => {
      if (!e.isTrusted || moving) return
      moving = true
      const now = await settle(120)
      moving = false
      if (now < 0 || now === at) return
      parent.postMessage({ offstage: 'own-go', at: now }, '*')
      setTimeout(() => location.reload(), 900)
    })
    // Trackpad og finger må ikke skubbe oplægget videre af sig selv.
    const hold = (e) => {
      const mine = part()
      for (let el = e.target instanceof Element ? e.target : null; el && mine?.contains(el) && el !== mine; el = el.parentElement) {
        const s = getComputedStyle(el)
        if (/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 2) return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    for (const type of ['wheel', 'touchmove']) addEventListener(type, hold, { capture: true, passive: false })
  }

  return { arrive, explore, part, forward: () => press(key), back: () => press(BACK[key]) }
}
