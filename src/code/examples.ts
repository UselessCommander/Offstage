import type { Code } from '../deck'

export type CodeSize = { width: number; height: number }
export const BLANK: Code & CodeSize = {
  html: '<h1>Hej</h1>',
  css: 'body {\n  display: grid;\n  place-items: center;\n}\nh1 {\n  color: var(--accent);\n  font-size: 90px;\n}',
  js: '',
  width: 800, height: 450,
}
export const EXAMPLES: ({ name: string; text: string } & Code & CodeSize)[] = [
  {
    name: 'Animeret overskrift', text: 'Ordene glider op ét ad gangen', width: 1300, height: 260,
    html: '<h1>Tillid tager tid at bygge</h1>',
    css: 'body {\n  display: grid;\n  align-items: center;\n}\nh1 {\n  font-size: 110px;\n  overflow: hidden;\n}\nspan {\n  display: inline-block;\n  animation: op .7s cubic-bezier(.2, .8, .2, 1) backwards;\n}\n@keyframes op {\n  from { transform: translateY(110%); opacity: 0; }\n}',
    js: "const h1 = document.querySelector('h1')\nh1.innerHTML = h1.textContent.split(' ')\n  .map((ord, i) => `<span style=\"animation-delay:${i * 0.14}s\">${ord}</span>`)\n  .join(' ')",
  },
  {
    name: 'Tæller', text: 'Tæller fra 0 op til dit tal', width: 520, height: 320,
    html: '<strong>0</strong>\n<p>gyldige besvarelser</p>',
    css: 'body {\n  display: grid;\n  place-content: center;\n  text-align: center;\n}\nstrong {\n  color: var(--accent);\n  font: 700 180px/1 var(--font-heading);\n  font-variant-numeric: tabular-nums;\n}\np {\n  margin: 8px 0 0;\n}',
    js: "const slut = 33\nconst tid = 1500\nconst tal = document.querySelector('strong')\nconst start = performance.now()\nfunction tæl(nu) {\n  const t = Math.min(1, (nu - start) / tid)\n  tal.textContent = Math.round(slut * (1 - (1 - t) ** 3))\n  if (t < 1) requestAnimationFrame(tæl)\n}\nrequestAnimationFrame(tæl)",
  },
  {
    name: 'Knap', text: 'Skifter farve, når du klikker', width: 460, height: 180,
    html: '<button>Klik på mig</button>',
    css: 'body {\n  display: grid;\n  place-items: center;\n}\nbutton {\n  padding: 26px 48px;\n  border: 0;\n  border-radius: 10px;\n  background: var(--accent);\n  color: var(--bg);\n  font: 600 40px var(--font-body);\n  cursor: pointer;\n  transition: background .25s;\n}\nbutton.til {\n  background: var(--accent-2);\n  color: var(--text);\n}',
    js: "document.querySelector('button').onclick = (e) => {\n  e.currentTarget.classList.toggle('til')\n}",
  },
]

/** Effekter lægges på det, der allerede er på slidet. */
export const EFFECTS_READY: { name: string; code: Code }[] = [
  {
    name: 'Bogstaver ét ad gangen',
    code: {
      html: '',
      css: '.bogstav {\n  display: inline-block;\n  white-space: pre;\n  animation: ind .5s cubic-bezier(.2, .8, .2, 1) backwards;\n}\n@keyframes ind {\n  from { opacity: 0; transform: translateY(.6em); }\n}',
      js: "// Fed og farvet tekst beholder sit udseende, og hvert ord holdes samlet.\nconst tekster = []\nconst find = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)\nwhile (find.nextNode()) tekster.push(find.currentNode)\nlet nr = 0\nfor (const tekst of tekster) {\n  const dele = tekst.data.split(/(\\s+)/).map((del) => {\n    if (!del.trim()) return del\n    const ord = document.createElement('span')\n    ord.style.display = 'inline-block'\n    for (const b of del) {\n      const s = document.createElement('span')\n      s.className = 'bogstav'\n      s.textContent = b\n      s.style.animationDelay = `${nr++ * 0.045}s`\n      ord.append(s)\n    }\n    return ord\n  })\n  tekst.replaceWith(...dele)\n}",
    },
  },
  { name: 'Langsom zoom', code: { html: '', css: 'element {\n  animation: zoom 12s ease-out both;\n}\n@keyframes zoom {\n  to { transform: scale(1.12); }\n}', js: '' } },
  { name: 'Løft, når musen er over', code: { html: '', css: 'element {\n  animation: op .25s ease-out both;\n}\n@keyframes op {\n  to { transform: translateY(-14px) scale(1.03); box-shadow: 0 24px 50px rgb(0 0 0 / .25); }\n}', js: '', start: 'hover' } },
]
/** Så en effekt kan vises i biblioteket: den bliver lagt på et lille eksempel. */
export const effectPreview = ({ css, js }: Code): Code => ({
  html: '<div class="sf-element">Offstage</div>',
  css: `body{display:grid;place-content:center}.sf-element{padding:24px 40px;border-radius:10px;background:var(--accent);color:var(--bg);font:700 64px var(--font-heading)}\n${css.includes('{') ? css.replace(/(^|[\s,>+~(}])(element|:scope)(?=[\s,>+~:.#[{)])/g, '$1.sf-element') : `.sf-element{${css}}`}`,
  js: js.trim() ? `(async (element) => {\n${js}\n})(document.querySelector('.sf-element'))` : '',
})

export const codeHtml = (id: string, { width, height }: CodeSize) =>
  `<div data-code-box="" data-code="${id}" style="position:absolute;margin:0;width:${width}px;height:${height}px"></div>`

/** Én samlet blok, fx fra en AI, bliver delt i HTML, CSS og JavaScript. */
export function splitBlock(text: string): Code | null {
  if (!/<(style|script|html|!doctype)\b/i.test(text)) return null
  const page = new DOMParser().parseFromString(text, 'text/html')
  const css: string[] = []
  const js: string[] = []
  page.querySelectorAll('style').forEach((el) => { css.push(el.textContent!.trim()); el.remove() })
  page.querySelectorAll('script:not([src])').forEach((el) => {
    const type = el.getAttribute('type') ?? ''
    if (type && !/javascript/i.test(type)) return
    js.push(el.textContent!.trim())
    el.remove()
  })
  const inline = page.body.getAttribute('style')
  if (inline) css.unshift(`body { ${inline} }`)
  if (page.body.className) js.unshift(`document.body.className = ${JSON.stringify(page.body.className)}`)
  const outside = [...page.head.querySelectorAll('script[src], link[rel=stylesheet]')].map((el) => el.outerHTML)
  return { html: [...outside, page.body.innerHTML.trim()].filter(Boolean).join('\n'), css: css.join('\n\n'), js: js.join('\n\n') }
}
