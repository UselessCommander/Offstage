import { invoke } from '@tauri-apps/api/core'
import { withCamera } from '../camera'
import { codeHtml } from '../code/examples'
import { VARS } from '../code/look'
import { approve } from '../code/trust'
import { type Code, type Deck, heightFor, type Slide, slideUrl } from '../deck'
import type { useDeck } from '../useDeck'

type Store = ReturnType<typeof useDeck>
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
type Arguments = Record<string, unknown>

const text = (value: string): Content[] => [{ type: 'text', text: value }]
const json = (value: unknown) => text(JSON.stringify(value, null, 1))

function string(args: Arguments, name: string, optional = false) {
  const value = args[name]
  if (typeof value === 'string') return value
  if (value === undefined && optional) return undefined as unknown as string
  throw `${name} must be a string.`
}

/** Lange indlejrede billeder fylder uden at sige AI'en noget. */
const SHORTENED = /data:[\w/+.-]+;base64,…\[\d+ characters\]/
const shorten = (html: string) => html.replace(/(data:[\w/+.-]+;base64,)([A-Za-z0-9+/=]{200,})/g, (_, start, data) => `${start}…[${data.length} characters]`)
function refuseShortened(html: string) {
  if (SHORTENED.test(html)) throw 'The HTML contains a shortened data: image from get_slide. Use edit_slide around it, so the picture is kept.'
}

/** Tråde, der ikke er løst. */
const open = (slide: Slide) => (slide.comments ?? []).filter((c) => !c.to && !c.done)

function firstWords(html: string) {
  const document = new DOMParser().parseFromString(html.replace(/<(?=\/?(p|div|h\d|li|br|td|section)\b)/gi, ' <'), 'text/html')
  document.querySelectorAll('script, style').forEach((el) => el.remove())
  return (document.body.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 90)
}

function replaceOnce(before: string, old: string, next: string, where: string) {
  if (!old) throw 'old_text is empty.'
  let parts = before.split(old)
  if (parts.length === 1) {
    // Under et samarbejde kan mellemrum og semikolon i style være skrevet lidt anderledes.
    const loose = old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s*:\s*/g, '\\s*:\\s*').replace(/\s*;\s*/g, '\\s*;?\\s*').replace(/"/g, ';?"').replace(/\s+/g, '\\s+')
    parts = before.split(new RegExp(loose))
  }
  if (parts.length === 1) throw `old_text was not found in ${where}. The person may have changed it. Read the slide again with get_slide.`
  if (parts.length > 2) throw `old_text occurs ${parts.length - 1} times in ${where}. Include more of the text around it.`
  return parts.join(next)
}

export function makeTools(store: () => Store, selected: () => string | undefined, touched: (ids: string[]) => void) {
  const deck = () => store().now() ?? fail('No presentation is open.')
  const fail = (message: string): never => { throw message }
  const find = (id: string) => {
    const index = deck().slides.findIndex((s) => s.id === id)
    if (index < 0) fail(`There is no slide with id ${id}. Call get_presentation for the current list.`)
    return { index, slide: deck().slides[index] }
  }
  const change = (edit: (deck: Deck) => Deck, ids: string[]) => {
    if (store().isLocked()) fail('The person is only viewing this presentation and cannot change it.')
    store().changeOutside(edit)
    touched(ids)
  }
  const patch = (id: string, part: Partial<Slide>) =>
    change((d) => ({ ...d, slides: d.slides.map((s) => (s.id === id ? { ...s, ...part } : s)) }), [id])

  const tools: Record<string, (args: Arguments) => Promise<Content[]> | Content[]> = {
    get_presentation: () => json({
      title: deck().title,
      looking_at: selected() ?? null,
      slides: deck().slides.map((s, i) => ({ number: i + 1, id: s.id, text: firstWords(s.html), notes: s.notes ? `${s.notes.split(/\s+/).length} words` : 'none', ...(s.hidden && { hidden: true }), ...(s.transition && { transition: s.transition }), ...(open(s).length && { open_comments: open(s).length }) })),
      minutes: deck().minutes ?? null,
    }),

    get_slide: (args) => {
      const { slide, index } = find(string(args, 'id'))
      const source = deck().sources[slide.source]
      const sharing = deck().slides.flatMap((s, i) => (s.source === slide.source ? [i + 1] : []))
      return text([
        `Slide ${index + 1} (${slide.id})`,
        slide.width && slide.width !== 1920 && `The canvas of this slide is ${slide.width} px wide and ${heightFor(slide.width)} px high, not 1920 × 1080.`,
        `--- HTML ---\n${shorten(slide.html)}`,
        `--- NOTES ---\n${slide.notes || '(none)'}`,
        slide.comments?.length && `--- COMMENTS (from people, about this slide) ---\n${open(slide).map((c) => `[${c.id}] ${c.author}: ${c.text}${(slide.comments ?? []).filter((r) => r.to === c.id).map((r) => `\n  reply from ${r.author}: ${r.text}`).join('')}`).join('\n') || '(all are resolved)'}`,
        slide.codes && `--- CODE (elements with data-code="id") ---\n${Object.entries(slide.codes).filter(([id]) => slide.html.includes(`data-code="${id}"`)).map(([id, c]) => `[${id}]${c.start ? ` starts: ${c.start}` : ''}\n${(['html', 'css', 'js'] as const).filter((p) => c[p]).map((p) => `${p.toUpperCase()}:\n${c[p]}`).join('\n')}`).join('\n\n')}`,
        slide.before && `--- WRAPPED IN ---\n${slide.before}`,
        `--- SHARED BY SLIDES ${sharing.join(', ')} ---\n${shorten(source.head).slice(0, 60000)}`,
      ].filter(Boolean).join('\n\n'))
    },

    add_slides: async (args) => {
      const html = string(args, 'html')
      refuseShortened(html)
      const { deck: added, warnings } = await invoke<{ deck: Deck; warnings: string[] }>('import_text', { html })
      const slides = deck().slides
      const after = string(args, 'after', true)
      const at = after === 'start' ? 0 : after ? find(after).index + 1 : slides.length
      let created = added.slides
      let sources = added.sources
      const own = Object.values(added.sources)[0]
      if (slides.length && !/<style|<link/i.test(own.head)) {
        const from = string(args, 'style_from', true)
        const like = from ? find(from).slide : slides[Math.max(0, at - 1)]
        created = created.map((s) => ({ ...s, source: like.source, before: like.before, after: like.after, width: like.width }))
        sources = {}
      }
      change((d) => ({
        ...d,
        title: d.slides.length ? d.title : added.title,
        sources: { ...d.sources, ...sources },
        slides: [...d.slides.slice(0, at), ...created, ...d.slides.slice(at)],
      }), created.map((s) => s.id))
      return json({ added: created.map((s, i) => ({ number: at + i + 1, id: s.id })), warnings, next: 'Check each one with view_slide.' })
    },

    edit_slide: (args) => {
      const { slide } = find(string(args, 'id'))
      const next = string(args, 'new_text')
      refuseShortened(next)
      patch(slide.id, { html: replaceOnce(slide.html, string(args, 'old_text'), next, 'the slide') })
      return text('Changed. Check it with view_slide.')
    },

    set_slide: (args) => {
      const { slide } = find(string(args, 'id'))
      const html = string(args, 'html', true)
      const notes = string(args, 'notes', true)
      if (html === undefined && notes === undefined) fail('Give html, notes or both.')
      if (html !== undefined) {
        refuseShortened(html)
        if (!html.trim()) fail('html is empty. Use delete_slides to remove a slide.')
        if (/<aside[^>]*\bnotes\b/i.test(html)) fail('Put speaker notes in the notes parameter, not in the HTML.')
        if (/<(html|head|body)[\s>]/i.test(html)) fail('Give only the slide itself, normally one <section>. Change shared CSS with edit_style.')
      }
      patch(slide.id, { ...(html !== undefined && { html: html.trim() }), ...(notes !== undefined && { notes }) })
      return text(html !== undefined ? 'Changed. Check it with view_slide.' : 'Notes changed.')
    },

    set_code: async (args) => {
      const { slide } = find(string(args, 'id'))
      const number = (name: string, normal: number, least: number) => {
        const value = args[name]
        if (value === undefined) return normal
        if (typeof value !== 'number' || !Number.isFinite(value) || value < least) fail(`${name} must be a number of at least ${least}.`)
        return Math.round(value as number)
      }
      let id = string(args, 'code', true)
      const old = id ? slide.codes?.[id] : undefined
      if (id && (!old || !slide.html.includes(`data-code="${id}"`))) fail(`There is no code element ${id} on that slide.`)
      const code: Code = { ...old, html: string(args, 'html', true) ?? old?.html ?? '', css: string(args, 'css', true) ?? old?.css ?? '', js: string(args, 'js', true) ?? old?.js ?? '' }
      if (!code.html.trim() && !code.js.trim()) fail('Give html, js or both.')
      let html = slide.html
      if (!id) {
        id = (await invoke<string>('create_id')).slice(0, 12)
        const box = document.createElement('div')
        box.innerHTML = codeHtml(id, { width: number('width', 800, 20), height: number('height', 450, 20) })
        const el = box.firstElementChild as HTMLElement
        el.style.left = `${number('x', 200, -9999)}px`
        el.style.top = `${number('y', 200, -9999)}px`
        // Inde i slidets yderste element, så det følger slidet.
        const at = html.lastIndexOf('</')
        html = at > 0 ? html.slice(0, at) + el.outerHTML + html.slice(at) : html + el.outerHTML
      }
      approve([code])
      patch(slide.id, { html, codes: { ...slide.codes, [id]: code } })
      return json({ code: id, next: `Check it with view_slide. CSS variables from the presentation: ${VARS.join(', ')}.` })
    },

    set_element_code: async (args) => {
      const { slide } = find(string(args, 'id'))
      const page = new DOMParser().parseFromString(`<body>${slide.html}</body>`, 'text/html')
      let found: Element[] = []
      try { found = [...page.body.querySelectorAll(string(args, 'selector'))] } catch { fail('selector is not a valid CSS selector.') }
      if (found.length !== 1) fail(`selector matches ${found.length} elements on the slide. It must match exactly one.`)
      const el = found[0]
      if (el.hasAttribute('data-code-box')) fail('That is a code element. Use set_code.')
      const old = slide.codes?.[el.getAttribute('data-code') ?? '']
      const start = string(args, 'start', true) ?? (old?.start || 'show')
      if (!['show', 'next', 'click', 'hover'].includes(start)) fail('start must be show, next, click or hover.')
      const css = string(args, 'css', true) ?? old?.css ?? ''
      const js = string(args, 'js', true) ?? old?.js ?? ''
      if (!css.trim() && !js.trim()) fail('Give css, js or both.')
      if (/<\/?(style|script)/i.test(css + js)) fail('Give plain CSS and JavaScript, without tags.')
      const id = old ? el.getAttribute('data-code')! : (await invoke<string>('create_id')).slice(0, 12)
      el.setAttribute('data-code', id)
      if (start === 'next' && !el.hasAttribute('data-step')) {
        if (!el.hasAttribute('data-enter')) el.setAttribute('data-enter', 'code')
        el.setAttribute('data-step', String(Math.max(0, ...[...page.querySelectorAll('[data-step]')].map((e) => Number(e.getAttribute('data-step')) || 0)) + 1))
      } else if (start !== 'next' && el.getAttribute('data-enter') === 'code') {
        el.removeAttribute('data-enter')
        el.removeAttribute('data-step')
      }
      const code: Code = { html: '', css, js, ...(start !== 'show' && { start }) }
      approve([code])
      patch(slide.id, { html: page.body.innerHTML, codes: { ...slide.codes, [id]: code } })
      return json({ code: id, next: 'It only runs while presenting, so view_slide shows the element without it.' })
    },

    remove_code: (args) => {
      const { slide } = find(string(args, 'id'))
      const id = string(args, 'code')
      if (!slide.codes?.[id]) fail(`There is no code element ${id} on that slide.`)
      const page = new DOMParser().parseFromString(`<body>${slide.html}</body>`, 'text/html')
      page.querySelectorAll(`[data-code="${CSS.escape(id)}"]`).forEach((el) => {
        if (el.hasAttribute('data-code-box')) return el.remove()
        el.removeAttribute('data-code')
        if (el.getAttribute('data-enter') !== 'code') return
        el.removeAttribute('data-enter')
        el.removeAttribute('data-step')
      })
      const { [id]: _, ...codes } = slide.codes!
      patch(slide.id, { html: page.body.innerHTML, codes: Object.keys(codes).length ? codes : undefined })
      return text('The code is removed.')
    },

    edit_style: (args) => {
      const { slide } = find(string(args, 'id'))
      const old = string(args, 'old_text', true)
      const next = string(args, 'new_text')
      refuseShortened(next)
      const { head } = deck().sources[slide.source]
      if (!old && /<\/?(style|script)/i.test(next)) fail('Give CSS rules only, without <style>.')
      const changed = old ? replaceOnce(head, old, next, 'the shared CSS') : `${head}\n<style>${next}</style>`
      const ids = deck().slides.filter((s) => s.source === slide.source).map((s) => s.id)
      change((d) => ({ ...d, sources: { ...d.sources, [slide.source]: { ...d.sources[slide.source], head: changed } } }), ids)
      return text(`Changed for ${ids.length} slide(s). Check a few with view_slide.`)
    },

    slide_settings: (args) => {
      const { slide } = find(string(args, 'id'))
      const part: Partial<Slide> = {}
      if (args.transition !== undefined) {
        if (!['none', 'fade', 'push', 'morph'].includes(String(args.transition))) fail('transition must be none, fade, push or morph.')
        part.transition = args.transition === 'none' ? undefined : String(args.transition)
      }
      if (typeof args.hidden === 'boolean') part.hidden = args.hidden || undefined
      if (!Object.keys(part).length) fail('Give transition, hidden or both.')
      patch(slide.id, part)
      return text('Changed.')
    },

    resolve_comment: (args) => {
      const { slide } = find(string(args, 'id'))
      const id = string(args, 'comment')
      if (!slide.comments?.some((c) => c.id === id && !c.to)) fail(`There is no comment ${id} on that slide.`)
      patch(slide.id, { comments: slide.comments!.map((c) => (c.id === id ? { ...c, done: true } : c)) })
      return text('The comment is marked as resolved.')
    },

    move_slide: (args) => {
      const { slide } = find(string(args, 'id'))
      const to = Number(args.to)
      if (!Number.isInteger(to) || to < 1 || to > deck().slides.length) fail(`to must be between 1 and ${deck().slides.length}.`)
      change((d) => {
        const rest = d.slides.filter((s) => s.id !== slide.id)
        rest.splice(to - 1, 0, slide)
        return { ...d, slides: rest }
      }, [slide.id])
      return text(`Slide moved to number ${to}.`)
    },

    delete_slides: (args) => {
      if (!Array.isArray(args.ids) || !args.ids.length) fail('ids must be a list of slide ids.')
      const ids = new Set((args.ids as unknown[]).map(String))
      ids.forEach(find)
      change((d) => ({ ...d, slides: d.slides.filter((s) => !ids.has(s.id)) }), [])
      return text(`Deleted ${ids.size} slide(s). ${deck().slides.length} left.`)
    },

    set_title: (args) => {
      const title = string(args, 'title').trim()
      change((d) => ({ ...d, title }), [])
      return text('Title changed.')
    },

    view_slide: async (args) => {
      const { slide } = find(string(args, 'id'))
      await store().sync()
      return withCamera(false, async (shoot) => {
        const { problems, picture } = await shoot(slideUrl(deck(), find(slide.id).slide))
        const report = problems.length ? `Layout problems:\n- ${problems.join('\n- ')}` : 'No layout problems found.'
        const match = picture.match(/^data:([^;]+);base64,(.+)$/)
        if (!match) return text(`${report}\n\nNo picture this time (${picture}). The layout check above still applies.`)
        return [{ type: 'image' as const, data: match[2], mimeType: match[1] }, ...text(report)]
      })
    },
  }
  return tools
}
