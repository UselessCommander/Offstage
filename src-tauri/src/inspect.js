// Import: finder ud af, om siden er et oplæg eller en almindelig side, og hvor den kan deles.
// Sidens egne scripts kører ikke her. Ramme og knapper ligger i et shadow DOM uden for siden.
(() => {
  const send = (type, data = {}) => parent.postMessage({ offstage: 'inspect', type, ...data }, '*')
  const css = (el) => getComputedStyle(el)
  const rect = (el) => el.getBoundingClientRect()
  const shown = (el) => {
    const r = rect(el)
    return r.width > 1 && r.height > 1 && css(el).visibility !== 'hidden'
  }
  const words = (el) => {
    let total = 0
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (!/^(STYLE|SCRIPT|TEMPLATE)$/.test(walker.currentNode.parentElement?.tagName)) total += walker.currentNode.data.trim().length
    return total
  }
  const outermost = (selector) => [...document.body.querySelectorAll(selector)].filter((el) => !el.parentElement.closest(selector))

  // ---------- Er det et oplæg? ----------

  /** Ens søskende med samme klasse, fx .page eller .screen. */
  function repeated() {
    const found = new Set()
    for (const parent of [document.body, ...document.body.querySelectorAll('*')]) {
      if (parent.children.length < 2) continue
      const count = new Map()
      for (const child of parent.children) for (const name of child.classList) {
        const key = `${child.tagName.toLowerCase()}.${CSS.escape(name)}`
        count.set(key, (count.get(key) ?? 0) + 1)
      }
      for (const [key, n] of count) if (n > 1 && n >= parent.children.length / 2) found.add(key)
      if (found.size > 30) break
    }
    return [...found]
  }

  /** Fylder den skærmen, eller har den form som et slide? */
  function screen(el) {
    const r = rect(el)
    const ratio = r.width / r.height
    return (r.width >= innerWidth * 0.9 && Math.abs(r.height - innerHeight) <= 3) || (r.width >= 600 && ratio > 1.3 && ratio < 1.9)
  }
  const same = (list) => list.every((el) => Math.abs(rect(el).width - rect(list[0]).width) < 3 && Math.abs(rect(el).height - rect(list[0]).height) < 3)

  /** Typisk skriftstørrelse, vægtet efter hvor meget tekst der er. Websider er små, slides er store. */
  function typeSize() {
    let sum = 0
    let total = 0
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const n = walker.currentNode.data.trim().length
      if (!n || !walker.currentNode.parentElement) continue
      sum += n * parseFloat(css(walker.currentNode.parentElement).fontSize)
      total += n
    }
    return total ? sum / total : 0
  }

  function decide(notes) {
    const total = Math.max(1, words(document.body))
    for (const selector of ['section', '.slide', ...repeated()]) {
      const all = outermost(selector)
      if (!all.length || (all.length < 2 && selector !== 'section')) continue
      const visible = all.filter(shown)
      const inside = all.reduce((sum, el) => sum + words(el), 0) / total
      const outside = [...document.body.querySelectorAll('header, nav, footer, main > *, body > *')]
        .filter((el) => !/^(SCRIPT|STYLE|LINK|BUTTON|SVG)$/i.test(el.tagName) && shown(el) && words(el) > 25 && !all.some((s) => s.contains(el) || el.contains(s)))
      const known = selector === '.slide' || notes || !!document.querySelector('.reveal .slides > section')
      const strong = all.length > 1 && visible.length > 0 && visible.every(screen) && same(visible)
      const named = known && inside > 0.6
      const plain = selector === 'section' && !outside.length && typeSize() >= 20 && visible.every((el) => el.scrollHeight <= innerHeight + 2)
      if ((strong && inside > 0.5) || named || plain) {
        const r = visible.length ? rect(visible[0]) : { width: 0, height: 0 }
        return {
          deck: true, selector, count: all.length,
          size: visible.length && same(visible) ? { width: Math.round(r.width), height: Math.round(r.height) } : null,
          left: [...new Set(outside.filter((el) => !outside.some((o) => o !== el && o.contains(el))).map(label))],
          // Hvor meget der er plads til, før noget bliver skåret af.
          tall: all.flatMap((el, i) => (shown(el) && el.scrollHeight > Math.max(el.clientHeight, strong ? 0 : innerHeight) + 20 ? [i + 1] : [])),
        }
      }
    }
    if (bottom() <= innerHeight + 5 && typeSize() >= 20) return { deck: true, selector: '', count: 1, size: null, left: [], tall: [] }
    return { deck: false }
  }

  // ---------- Blokke ----------

  let blocks = []
  let elastic = []
  const label = (el) => {
    const name = { NAV: 'menu', HEADER: 'header', FOOTER: 'footer' }[el.tagName]
    if (name) return name
    const heading = el.matches('h1,h2,h3') ? el : el.querySelector('h1,h2,h3')
    return (heading ?? el).textContent.trim().replace(/\s+/g, ' ').slice(0, 40)
  }
  const flowing = (el) => [...el.children].filter((c) => !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(c.tagName) && shown(c) && (rect(c).height > 4))
  const bare = (el) => ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())

  function find(el) {
    const found = []
    const height = rect(el).height
    for (const child of flowing(el)) {
      const inner = flowing(child)
      const fixed = /^(fixed|sticky)$/.test(css(child).position)
      const stacked = bare(child) && inner.length > 1 && inner.every((c, i) => !i || rect(c).top >= rect(inner[i - 1]).bottom - 8 || css(c).position === 'fixed')
      const only = bare(child) && inner.length === 1
      const whole = /^(SECTION|ARTICLE|HEADER|FOOTER|NAV|ASIDE|UL|OL|TABLE|FIGURE|FORM)$/.test(child.tagName)
      const tall = rect(child).height
      const open = !fixed && (whole ? tall > innerHeight * 3 && !/^(UL|OL|TABLE|HEADER|FOOTER|NAV)$/.test(child.tagName) : tall > innerHeight * 1.25 || tall > height * 0.8)
      if (open && (stacked || (only && tall > innerHeight * 1.25))) found.push(...find(child))
      else found.push(child)
    }
    return found
  }

  /** Indhold, der er sat til skærmens højde, måles uden, så siden kan vises på en mindre skærm. */
  function natural(el) {
    const r = rect(el)
    if (Math.abs(r.height - innerHeight) > 3) return r.height
    const old = el.getAttribute('style')
    el.style.setProperty('min-height', '0', 'important')
    el.style.setProperty('height', 'auto', 'important')
    const height = rect(el).height
    old === null ? el.removeAttribute('style') : el.setAttribute('style', old)
    return height > 100 ? height : r.height
  }
  const parents = (el) => {
    const list = []
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) list.unshift(p)
    return list
  }
  const padding = (el) => parents(el).reduce((sum, p) => {
    const s = css(p)
    return sum + ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + (parseFloat(s[k]) || 0), 0)
  }, 0)
  const bottom = () => Math.max(0, ...flowing(document.body).filter((el) => css(el).position !== 'fixed').map((el) => rect(el).bottom + scrollY + (parseFloat(css(el).marginBottom) || 0))) + (parseFloat(css(document.body).paddingBottom) || 0)

  function measure() {
    elastic = blocks.map((el, i) => (elastic[i] ?? true) && Math.abs(rect(el).height - innerHeight) <= 3)
    return {
      page: bottom(),
      blocks: blocks.map((el) => {
        const r = rect(el)
        return { top: r.top + scrollY, bottom: r.bottom + scrollY, height: natural(el), padding: padding(el) }
      }),
    }
  }

  function describe() {
    blocks = find(document.body)
    elastic = []
    // Det, sidens scripts ville have tonet frem, skal kunne ses.
    for (const el of document.body.querySelectorAll('*')) if (Number(css(el).opacity) < 0.05) el.setAttribute('data-sf-show', '')
    return blocks.map((el) => {
      const r = rect(el)
      const heading = el.matches('h1,h2') || (!!el.querySelector('h1,h2') && r.height > 180)
      const menu = el.tagName === 'NAV' || css(el).position === 'fixed' || (r.height < 200 && !el.querySelector('h1') && (el.tagName === 'HEADER' || !!el.querySelector('nav')))
      return { label: label(el), extra: menu ? 'menu' : el.tagName === 'FOOTER' ? 'footer' : '', heading, large: r.height >= 180, title: el.matches('h1,h2') }
    })
  }

  // ---------- Vis, hvor siden deles ----------

  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:absolute;left:0;top:0;width:100%;height:0;z-index:2147483647'
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `<style>
    *{box-sizing:border-box}
    div,button{position:absolute;font:600 calc(13px/var(--s))/1.2 system-ui,sans-serif}
    .part{left:0;width:100%;border:calc(2px/var(--s)) solid #1a8f6d;pointer-events:none}
    .part.skip{border-color:#777;background:repeating-linear-gradient(45deg,#fffc 0 calc(8px/var(--s)),#ddddddcc 0 calc(16px/var(--s)))}
    .tag{left:0;top:0;padding:calc(4px/var(--s)) calc(9px/var(--s));background:#1a8f6d;color:#fff}
    .skip .tag{background:#666}
    button{pointer-events:auto;cursor:pointer;border:calc(1px/var(--s)) solid #1f5c4a;border-radius:calc(4px/var(--s));background:#fff;color:#1b211f;padding:calc(5px/var(--s)) calc(10px/var(--s));white-space:nowrap}
    button:hover{background:#e2efe9}
    button:focus-visible{outline:calc(3px/var(--s)) solid #e8a33a}
    .part button{right:calc(8px/var(--s));top:calc(8px/var(--s))}
    .cut{left:50%;transform:translate(-50%,-50%);z-index:2}
    .cut.off{opacity:.75;border-style:dashed}
  </style><div class="layer" style="inset:0 0 auto 0"></div>`
  const layer = shadow.querySelector('.layer')
  const add = (parent, tag, name, text) => {
    const el = document.createElement(tag)
    el.className = name
    if (text) el.textContent = text
    parent.append(el)
    return el
  }
  let drawn = null
  /** Rammen er højere end en skærm, mens siden deles. Det må ikke strække det, der fylder en hel skærm. */
  let frozen = []
  function freeze(on) {
    for (const [el, style] of frozen) style === null ? el.removeAttribute('style') : el.setAttribute('style', style)
    frozen = []
    if (on) blocks.forEach((el, i) => {
      if (!elastic[i]) return
      frozen.push([el, el.getAttribute('style')])
      el.style.setProperty('height', 'auto', 'important')
      el.style.setProperty('min-height', `${Math.round((innerWidth * 9) / 16)}px`, 'important')
    })
  }
  function draw({ groups, scale }) {
    drawn = { groups, scale }
    freeze(true)
    host.style.setProperty('--s', String(scale))
    layer.textContent = ''
    const at = (i) => rect(blocks[i])
    let number = 0
    for (const g of groups) {
      const list = blocks.slice(g.from, g.to + 1).map(rect)
      const top = Math.min(...list.map((r) => r.top)) + scrollY
      const part = add(layer, 'div', g.skip ? 'part skip' : 'part')
      part.style.top = `${top}px`
      part.style.height = `${Math.max(...list.map((r) => r.bottom)) + scrollY - top}px`
      add(part, 'div', 'tag', g.skip ? 'Kommer ikke med' : `Slide ${++number}`)
      add(part, 'button', '', g.skip ? 'Tag med' : 'Udelad').onclick = () => send('skip', { from: g.from, to: g.to })
      for (let i = g.from + 1; i <= g.to; i++) if (!g.skip && at(i).top - at(i - 1).top > 60 / scale) line(i, false)
      const next = groups[groups.indexOf(g) + 1]
      if (next && !next.skip && !g.skip) line(next.from, true)
    }
    function line(i, on) {
      const button = add(layer, 'button', on ? 'cut' : 'cut off', on ? 'Saml' : 'Del her')
      button.style.top = `${at(i).top + scrollY}px`
      button.onclick = () => send('cut', { at: i })
    }
  }

  // ---------- Byg slides ----------

  const openTag = (el) => el.cloneNode(false).outerHTML.replace(/<\/[^<>]+>$/, '')
  function build(groups) {
    // Ikoner ligger ofte som usynlige symboler øverst på siden.
    const symbols = [...document.body.querySelectorAll('svg')].filter((s) => s.querySelector('symbol') && !blocks.some((b) => b.contains(s)))
    return groups.map(({ from, to }) => {
      const list = blocks.slice(from, to + 1)
      const shared = parents(list[0]).filter((p) => p !== document.body && list.every((b) => p.contains(b)))
      const root = shared.at(-1) ?? document.body
      const space = `100vh - ${Math.round(padding(list[0]))}px`
      const main = list.reduce((a, b) => (rect(b).height > rect(a).height ? b : a))
      const others = list.reduce((sum, b) => sum + (b === main ? 0 : rect(b).height), 0)
      const fills = list.length === 1 || /^(SECTION|HEADER|ARTICLE|MAIN)$/.test(main.tagName)

      list.forEach((el) => el.setAttribute('data-sf-block-id', blocks.indexOf(el)))
      const copy = root.cloneNode(true)
      list.forEach((el) => el.removeAttribute('data-sf-block-id'))
      const chosen = [...copy.querySelectorAll('[data-sf-block-id]')]
      const prune = (el) => {
        for (const node of [...el.childNodes]) {
          if (node.nodeType !== 1) { if (!chosen.length || node.nodeType === 8 || !node.data?.trim()) node.remove() }
          else if (chosen.includes(node)) continue
          else if (chosen.some((c) => node.contains(c))) prune(node)
          else node.remove()
        }
      }
      prune(copy)
      const target = chosen.find((el) => el.getAttribute('data-sf-block-id') === String(blocks.indexOf(main)))
      if (fills) {
        const s = css(main)
        const column = s.display.includes('flex') && s.flexDirection.startsWith('column')
        if (elastic[blocks.indexOf(main)]) target.style.height = 'auto'
        target.style.minHeight = `calc(${space}${others ? ` - ${Math.round(others)}px` : ''})`
        target.style.boxSizing = 'border-box'
        target.style.alignContent = 'center'
        if (column) target.style.justifyContent = 'center'
      }
      chosen.forEach((el) => el.removeAttribute('data-sf-block-id'))
      copy.querySelectorAll('[data-sf-show]').forEach((el) => el.removeAttribute('data-sf-show'))
      const wrap = fills ? '' : `<div style="min-height:calc(${space});display:flow-root;align-content:center">`
      const tags = shared.map((p) => {
        const clean = p.cloneNode(false)
        clean.removeAttribute('data-sf-show')
        return openTag(clean)
      })
      return {
        before: symbols.map((s) => s.outerHTML).join('') + tags.join('') + wrap,
        after: (wrap && '</div>') + shared.map((p) => `</${p.tagName.toLowerCase()}>`).reverse().join(''),
        html: copy.innerHTML.trim(),
      }
    })
  }

  // ---------- Beskeder ----------

  const settled = async (width) => {
    for (let i = 0; i < 60 && innerWidth !== width; i++) await new Promise((r) => setTimeout(r, 16))
    await new Promise((r) => setTimeout(r, 30))
  }
  addEventListener('message', async (e) => {
    const m = e.data
    if (e.source !== parent || m?.offstage !== 'inspect') return
    if (m.width) await settled(m.width)
    if (m.type === 'decide') send('decide', decide(m.notes))
    else if (m.type === 'size') {
      const first = outermost(m.selector).find(shown)
      send('size', first ? { width: Math.round(rect(first).width), height: Math.round(rect(first).height) } : {})
    } else if (m.type === 'describe') send('describe', { blocks: describe() })
    else if (m.type === 'measure') send('measure', measure())
    else if (m.type === 'draw') draw(m)
    else if (m.type === 'clear') { layer.textContent = ''; drawn = null; freeze(false) }
    else if (m.type === 'build') {
      drawn = null
      freeze(false)
      send('build', { slides: build(m.groups) })
    }
  })
  addEventListener('resize', () => drawn && draw(drawn))
  // Links og formularer må ikke føre væk fra siden, mens den deles op.
  addEventListener('click', (e) => { if (e.target !== host) e.preventDefault() }, true)
  addEventListener('submit', (e) => e.preventDefault(), true)
  addEventListener('load', async () => {
    await document.fonts?.ready
    document.documentElement.append(host)
    send('ready')
  })
})()
