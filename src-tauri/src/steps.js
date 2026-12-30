/** Delene af en liste, en tabel eller et diagram, som kan komme frem én ad gangen. Hver del er en liste af elementer. */
export function sfParts(el) {
  if (el.hasAttribute('data-chart')) {
    const parts = []
    for (const e of el.querySelectorAll('[data-part]')) (parts[Number(e.getAttribute('data-part'))] ??= []).push(e)
    return parts.filter(Boolean)
  }
  if (el.tagName === 'TABLE') return [...el.querySelectorAll('tr')].filter((r) => !r.closest('thead')).map((r) => [r])
  const children = [...el.children].filter((c) => !/^(SCRIPT|STYLE|TEMPLATE|BR)$/.test(c.tagName))
  if (children.length === 1 && children[0].children.length > 1) return sfParts(children[0])
  const isText = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
  return isText || el.tagName === 'svg' ? [] : children.map((c) => [c])
}

/** Det, der kommer frem ved hvert klik. Bruges både til at tælle klik og til at vise dem, så de altid er enige. */
export function sfSteps(root) {
  const number = (el) => Number(el.getAttribute('data-step')) || 1
  const marked = [...root.querySelectorAll('[data-step]')].sort((a, b) => number(a) - number(b))
  const steps = []
  let last = null
  for (const el of marked) {
    const effect = el.getAttribute('data-enter') || 'fade'
    const parts = el.hasAttribute('data-parts') ? sfParts(el) : []
    if (parts.length > 1) {
      for (const part of parts) steps.push(part.map((e) => ({ el: e, of: el, effect })))
      last = null
    } else if (number(el) === last) steps.at(-1).push({ el, of: el, effect })
    else {
      steps.push([{ el, of: el, effect }])
      last = number(el)
    }
  }
  return steps
}
