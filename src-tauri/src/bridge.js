(() => {
  // Slides er isolerede, så navigationstaster sendes op til appen herfra.
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ', 'Home', 'End', 'Escape', 'b', 'B', 'n', 'N', '.']
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return
    if (e.key !== 'Escape' && e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (e.key === ' ' && e.target.closest?.('button, a, summary, video')) return
    e.preventDefault()
    parent.postMessage({ suffloer: 'key', key: e.key }, '*')
  })

  // Næste slide indlæses på forhånd. Start CSS-animationerne forfra, når det vises.
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.suffloer !== 'show') return
    for (const a of document.getAnimations()) {
      a.cancel()
      a.play()
    }
  })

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
