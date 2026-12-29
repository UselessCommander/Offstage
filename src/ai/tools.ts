import { invoke } from '@tauri-apps/api/core'
import { emitTo, once } from '@tauri-apps/api/event'
import { type Deck, type Slide, slideUrl } from '../deck'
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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Lytter, før `start` kører, så svaret ikke kan nå at komme først. */
async function reply<T>(event: string, start: () => Promise<unknown>, seconds: number) {
  let off = () => {}
  const got = new Promise<T>((resolve) => {
    void once<T>(event, (e) => resolve(e.payload)).then((stop) => { off = stop }).then(start)
  })
  try {
    return await Promise.race([got, wait(seconds * 1000).then(() => { throw 'The slide took too long to load.' })])
  } finally {
    off()
  }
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
    store().changeOutside(edit)
    touched(ids)
  }
  const patch = (id: string, part: Partial<Slide>) =>
    change((d) => ({ ...d, slides: d.slides.map((s) => (s.id === id ? { ...s, ...part } : s)) }), [id])

  const tools: Record<string, (args: Arguments) => Promise<Content[]> | Content[]> = {
    get_presentation: () => json({
      title: deck().title,
      looking_at: selected() ?? null,
      slides: deck().slides.map((s, i) => ({ number: i + 1, id: s.id, text: firstWords(s.html), notes: s.notes ? `${s.notes.split(/\s+/).length} words` : 'none' })),
    }),

    get_slide: (args) => {
      const { slide, index } = find(string(args, 'id'))
      const source = deck().sources[slide.source]
      const sharing = deck().slides.flatMap((s, i) => (s.source === slide.source ? [i + 1] : []))
      return text([
        `Slide ${index + 1} (${slide.id})`,
        `--- HTML ---\n${shorten(slide.html)}`,
        `--- NOTES ---\n${slide.notes || '(none)'}`,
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
        created = created.map((s) => ({ ...s, source: like.source, before: like.before, after: like.after }))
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
      try {
        await reply('snapshot-open', () => invoke('snapshot_open'), 15)
        const problems = await reply<string[]>('snapshot-ready', () => emitTo('snapshot', 'snapshot-show', slideUrl(deck(), find(slide.id).slide)), 15)
        const report = problems.length ? `Layout problems:\n- ${problems.join('\n- ')}` : 'No layout problems found.'
        const picture = await invoke<string>('snapshot_take').catch((e) => String(e))
        const match = picture.match(/^data:([^;]+);base64,(.+)$/)
        if (!match) return text(`${report}\n\nNo picture this time (${picture}). The layout check above still applies.`)
        return [{ type: 'image', data: match[2], mimeType: match[1] }, ...text(report)]
      } finally {
        await invoke('snapshot_close')
      }
    },
  }
  return tools
}
