/** Hvad et element gør, når det kommer frem. Står som data-attributter i HTML'en, så det følger med overalt. */
export function sfMotion(el, effect) {
  const number = (name, normal) => {
    const v = parseFloat(el.getAttribute(name) ?? '')
    return Number.isFinite(v) ? Math.min(30, Math.max(0, v)) : normal
  }
  let name = effect ?? el.getAttribute('data-enter') ?? (el.hasAttribute('data-step') ? 'fade' : 'none')
  let from = el.getAttribute('data-from') ?? ''
  // Sådan hed det før 1.4.
  if (name === 'up') [name, from] = ['slide', 'bottom']
  return {
    effect: name,
    from: from || (name === 'fly' || name === 'slide' || name === 'wipe' ? 'left' : ''),
    time: number('data-time', { fly: 0.8, bounce: 0.8, spin: 0.8, flip: 0.8 }[name] ?? 0.5),
    wait: number('data-wait', 0),
    loop: el.getAttribute('data-loop') ?? '',
  }
}

/** Afspiller bevægelsen ind og giver de animationer, der blev startet. */
export function sfPlay(el, motion, extra = 0) {
  const style = getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  const [bx = '0px', by = '0px'] = style.translate && style.translate !== 'none' ? style.translate.split(' ') : []
  const moved = (x, y) => ({ translate: `calc(${bx} + ${Math.round(x)}px) calc(${by} + ${Math.round(y)}px)` })
  const { effect, from, time, wait, loop } = motion
  const away = { left: [-(rect.right + 40), 0], right: [innerWidth - rect.left + 40, 0], top: [0, -(rect.bottom + 40)], bottom: [0, innerHeight - rect.top + 40] }[from] ?? [0, 0]
  const near = { left: [-90, 0], right: [90, 0], top: [0, -70], bottom: [0, 70] }[from] ?? [0, 0]
  const size = style.scale && style.scale !== 'none' ? style.scale : '1'
  const sized = (n) => ({ scale: size.split(' ').map((v) => Number(v) * n).join(' ') })
  const angle = style.rotate && /^-?[\d.]+deg$/.test(style.rotate) ? parseFloat(style.rotate) : 0
  const own = style.transform === 'none' ? '' : style.transform
  const soft = 'cubic-bezier(.2,.7,.2,1)'
  const frames = {
    fade: [[{ opacity: 0 }, {}], 'ease-out'],
    fly: [[moved(...away), {}], 'cubic-bezier(.16,1,.3,1)'],
    slide: [[{ opacity: 0, ...moved(...near) }, {}], soft],
    zoom: [[{ opacity: 0, ...sized(0.6) }, {}], soft],
    shrink: [[{ opacity: 0, ...sized(1.5) }, {}], soft],
    bounce: [[{ opacity: 0, ...sized(0.3) }, { opacity: 1, ...sized(1.1), offset: 0.55 }, { ...sized(0.95), offset: 0.78 }, {}], 'ease-out'],
    spin: [[{ opacity: 0, rotate: `${angle - 200}deg`, ...sized(0.4) }, {}], soft],
    flip: [[{ opacity: 0, transform: `perspective(1400px) rotateX(-85deg) ${own}` }, { opacity: 1, offset: 0.4 }, { transform: `perspective(1400px) rotateX(0deg) ${own}` }], soft],
    wipe: [[{ clipPath: { left: 'inset(-5% 100% -5% -5%)', right: 'inset(-5% -5% -5% 100%)', top: 'inset(-5% -5% 100% -5%)', bottom: 'inset(100% -5% -5% -5%)' }[from] }, { clipPath: 'inset(-5% -5% -5% -5%)' }], 'cubic-bezier(.6,0,.2,1)'],
    blur: [[{ opacity: 0, filter: 'blur(28px)' }, { filter: 'blur(0px)' }], 'ease-out'],
  }[effect]
  const started = []
  const delay = (wait + extra) * 1000
  if (frames && time > 0) started.push(el.animate(frames[0], { duration: time * 1000, delay, easing: frames[1], fill: 'backwards' }))
  const after = frames ? delay + time * 1000 : delay
  const forever = (list, duration, easing = 'ease-in-out') => started.push(el.animate(list, { duration, delay: after, iterations: Infinity, easing }))
  if (loop === 'pulse') forever([{}, sized(1.07), {}], 1800)
  else if (loop === 'float') forever([{}, moved(0, -16), {}], 3200)
  else if (loop === 'shake') forever([{}, { rotate: `${angle - 4}deg`, offset: 0.06 }, { rotate: `${angle + 4}deg`, offset: 0.14 }, { rotate: `${angle - 3}deg`, offset: 0.22 }, { rotate: `${angle}deg`, offset: 0.3 }, {}], 2200)
  else if (loop === 'spin') forever([{ rotate: `${angle}deg` }, { rotate: `${angle + 360}deg` }], 9000, 'linear')
  else if (loop === 'blink') forever([{}, { opacity: 0.3 }, {}], 1700)
  return started
}

/** Elementer, der bevæger sig af sig selv, når slidet kommer frem. */
export function sfAuto(root) {
  return [...root.querySelectorAll('[data-enter]:not([data-step]), [data-loop]:not([data-step])')]
}
/** Et element eller dets dele, der skal i gang én efter én. */
export function sfPlayAll(el, motion, extra = 0) {
  const parts = el.hasAttribute('data-parts') && !el.hasAttribute('data-step') ? sfParts(el) : []
  if (parts.length < 2) return sfPlay(el, motion, extra)
  return parts.flatMap((part, i) => part.flatMap((e) => sfPlay(e, { ...motion, loop: '' }, extra + i * 0.22)))
}
