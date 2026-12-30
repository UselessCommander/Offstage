/** Finder de ord i en tekst, der kan staves forkert. Adresser, forkortelser, tal og navne som FlowEffekt bliver sprunget over. */
export function spellWords(text) {
  const found = []
  for (const chunk of text.matchAll(/[^\s\u00a0]+/g)) {
    if (/@|:\/\/|^www\.|\p{L}\.\p{L}{2,}|[\\/_#{}<>=]/u.test(chunk[0])) continue
    for (const m of chunk[0].matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’-][\p{L}\p{M}\p{N}]+)*/gu)) {
      const word = m[0]
      if (word.length < 2 || /\p{N}/u.test(word) || /\p{Ll}\p{Lu}/u.test(word)) continue
      if (word.length < 6 && word === word.toUpperCase()) continue
      found.push({ at: chunk.index + m.index, word })
    }
  }
  return found
}
