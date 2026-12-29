// Slidens egne scripts kører ikke her, så det, de ville have vist, gøres synligt midlertidigt.
// Alt med data-sf- fjernes igen, før HTML'en gemmes.
function sfReveal(roots) {
  for (const root of roots) {
    const style = getComputedStyle(root)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      const added = ['active', 'present', 'visible', 'current'].filter((c) => !root.classList.contains(c))
      root.classList.add(...added)
      root.setAttribute('data-sf-cls', added.join(' '))
      if (getComputedStyle(root).display === 'none') root.setAttribute('data-sf-block', '')
    }
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const s = getComputedStyle(el)
      if (Number(s.opacity) < 0.05 || (s.visibility === 'hidden' && s.display !== 'none')) el.setAttribute('data-sf-show', '')
    }
  }
}
function sfNodes() {
  const nodes = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT)
  let start = null
  while (walker.nextNode()) if (walker.currentNode.data === 'sf-start') { start = walker.currentNode; break }
  for (let n = start?.nextSibling; n && !(n.nodeType === 8 && n.data === 'sf-end'); n = n.nextSibling) nodes.push(n)
  return nodes
}
