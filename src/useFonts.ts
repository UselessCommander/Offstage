import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef } from 'react'
import type { Deck } from './deck'

type Result = { replacements: Record<string, string>; failed: boolean }

const WEB_FONT = /(?:https?:)?\/\/fonts\.(?:googleapis|gstatic|bunny)\.(?:com|net)\/[^"'()\s<>]+/g

const textsOf = (deck: Deck, source: string) => [
  deck.sources[source].head,
  ...deck.slides.filter((s) => s.source === source).map((s) => s.html),
]

/** Lægger webskrifttyper ind i præsentationen, når den åbnes, eller når der kommer nye til. */
export function useFonts(
  deck: Deck | null,
  rewrite: (edit: (deck: Deck) => Deck) => void,
  onMessage: (message: string) => void,
) {
  const tried = useRef(new Set<string>())

  useEffect(() => {
    const retry = () => tried.current.clear()
    addEventListener('online', retry)
    return () => removeEventListener('online', retry)
  }, [])

  useEffect(() => {
    if (!deck) return
    for (const source of new Set(deck.slides.map((s) => s.source))) {
      const texts = textsOf(deck, source)
      const urls = texts.flatMap((t) => t.match(WEB_FONT) ?? [])
      const key = [source, ...new Set(urls)].join(' ')
      if (tried.current.has(key)) continue
      tried.current.add(key)
      void invoke<Result>('localize_fonts', { source, texts }).then(({ replacements, failed }) => {
        const pairs = Object.entries(replacements).sort((a, b) => b[0].length - a[0].length)
        const swap = (text: string) => pairs.reduce((t, [url, path]) => t.replaceAll(url, path), text)
        if (pairs.length) {
          rewrite((d) => !d.sources[source] ? d : {
            ...d,
            sources: { ...d.sources, [source]: { ...d.sources[source], head: swap(d.sources[source].head) } },
            slides: d.slides.map((s) => (s.source === source ? { ...s, html: swap(s.html) } : s)),
          })
        }
        if (failed) onMessage('Skrifttyperne kunne ikke hentes ned, så de mangler uden internet. Åbn præsentationen igen med internet, så prøver Offstage igen.')
      }, (e) => onMessage(String(e)))
    }
  }, [deck, rewrite, onMessage])
}
