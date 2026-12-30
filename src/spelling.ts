import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import type { Item } from './ui/Menu'

/** Ord, der er slået op. Sand betyder, at de er stavet forkert. */
const verdicts = new Map<string, boolean>()
const listeners = new Set<(words: string[]) => void>()
const ask = (words: string[]) => invoke<string[]>('spell_check', { words })

/** De af ordene, der er stavet forkert. */
export async function checkWords(words: string[]) {
  const fresh = [...new Set(words)].filter((w) => !verdicts.has(w))
  if (fresh.length) {
    const wrong = new Set(await ask(fresh))
    for (const word of fresh) verdicts.set(word, wrong.has(word))
  }
  return words.filter((w) => verdicts.get(w))
}

export async function learnWord(word: string) {
  await invoke('spell_learn', { word })
  // Andre bøjninger af ordet kan også være blevet rigtige.
  const old = [...verdicts].filter(([, bad]) => bad).map(([w]) => w)
  for (const w of old) verdicts.delete(w)
  await checkWords(old)
  for (const listen of listeners) listen(old)
}

/** Kaldes, når brugeren har lagt et ord i ordbogen. */
export function onLearned(listen: (words: string[]) => void) {
  listeners.add(listen)
  return () => { listeners.delete(listen) }
}

/** Menupunkterne til et ord, der er stavet forkert. Tomt ord giver ingen. */
export function useSpellItems(word: string, fix: (to: string) => void, failed: (message: string) => void): Item[] {
  const [found, setFound] = useState<{ word: string; list: string[] } | null>(null)
  useEffect(() => {
    if (!word) return
    let gone = false
    invoke<string[]>('spell_suggest', { word }).catch(() => []).then((list) => { if (!gone) setFound({ word, list }) })
    return () => { gone = true }
  }, [word])
  if (!word) return []
  const list = found?.word === word ? found.list : null
  return [
    ...(list?.length ? list.map((to): Item => ({ icon: 'spell', label: to, run: () => fix(to) })) : [{ icon: 'spell' as const, label: list ? 'Ingen forslag' : 'Finder forslag …', disabled: true, run: () => {} }]),
    { icon: 'plus', label: 'Læg i ordbogen', run: () => { learnWord(word).catch((e) => failed(String(e))) } },
  ]
}
