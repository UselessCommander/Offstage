// Import: venter, til sidens egne scripts er færdige, og sender det, de har lavet.
// React-sider har ellers ingen indhold, og Tailwind har ingen CSS, når scripts er slået fra i editoren.
(() => {
  const QUIET = 500
  const LONGEST = 6000
  let changed = 0
  new MutationObserver(() => { changed = performance.now() }).observe(document, { subtree: true, childList: true, characterData: true })

  const own = (el) => el?.hasAttribute?.('data-sf-own')
  const rules = (sheet) => {
    try { return [...sheet.cssRules].map((r) => r.cssText).join('\n') } catch { return '' }
  }
  function send() {
    const styles = []
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) {
      const node = sheet.ownerNode
      if (own(node) || node?.tagName === 'LINK') continue
      // Nogle biblioteker skriver reglerne uden om teksten i <style>.
      const css = node?.textContent.trim() || rules(sheet)
      if (css) styles.push(css)
    }
    const copy = document.documentElement.cloneNode(true)
    const drawn = [...document.querySelectorAll('canvas')]
    copy.querySelectorAll('canvas').forEach((canvas, i) => {
      try {
        const box = drawn[i].getBoundingClientRect()
        const image = document.createElement('img')
        image.src = drawn[i].toDataURL()
        image.alt = ''
        image.className = canvas.className
        image.id = canvas.id
        image.style.cssText = `${canvas.style.cssText};width:${Math.round(box.width)}px;height:${Math.round(box.height)}px`
        canvas.replaceWith(image)
      } catch { /* Tegnet med billeder fra et andet sted, så det kan ikke læses. */ }
    })
    copy.querySelectorAll('script, noscript, [data-sf-own], style').forEach((el) => el.remove())
    parent.postMessage({ offstage: 'captured', html: `<!doctype html>${copy.outerHTML}`, styles, text: copy.querySelector('body')?.textContent.replace(/\s+/g, ' ').length ?? 0 }, '*')
  }
  addEventListener('load', () => {
    const start = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      if ((now - changed < QUIET || now - start < 700) && now - start < LONGEST) return
      clearInterval(timer)
      send()
    }, 100)
  })
})()
