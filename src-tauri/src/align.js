// Bruges både af lærredet (edit.js) og af samarbejdet (src/collab).
/**
 * Parrer to lister af søskende, så så meget som muligt genbruges.
 * Giver [gammel, ny]-par i ny rækkefølge. -1 betyder indsat eller slettet.
 */
export function align(a, b, similar) {
  const pairs = []
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) pairs.push([start, start++])
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }

  const matches = []
  const [n, m] = [endA - start, endB - start]
  if (n && m && n * m <= 250000) {
    const width = m + 1
    const lengths = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] = a[start + i] === b[start + j]
        ? lengths[(i + 1) * width + j + 1] + 1
        : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1])
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[start + i] === b[start + j]) matches.push([start + i++, start + j++])
      else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i++
      else j++
    }
  }
  matches.push([endA, endB])

  let [i, j] = [start, start]
  for (const [toA, toB] of matches) {
    // Mellem to ens søskende er noget ændret. Samme slags element antages at være det samme.
    for (; j < toB; j++) {
      let k = i
      while (k < toA && !similar(k, j)) k++
      if (k === toA) { pairs.push([-1, j]); continue }
      while (i < k) pairs.push([i++, -1])
      pairs.push([i++, j])
    }
    while (i < toA) pairs.push([i++, -1])
    if (toA < endA) pairs.push([toA, toB])
    i = toA + 1
    j = toB + 1
  }
  for (let k = 0; endA + k < a.length; k++) pairs.push([endA + k, endB + k])
  return pairs
}

/** Det stykke, der er forskelligt: slet `remove` tegn ved `at`, og indsæt `insert`. */
export function textChange(before, after) {
  let at = 0
  const shortest = Math.min(before.length, after.length)
  while (at < shortest && before[at] === after[at]) at++
  let end = 0
  while (end < shortest - at && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  // Del aldrig en emoji midt over.
  const high = (c) => c >= 0xd800 && c <= 0xdbff
  const low = (c) => c >= 0xdc00 && c <= 0xdfff
  if (at && high(before.charCodeAt(at - 1))) at--
  if (end && low(before.charCodeAt(before.length - end))) end--
  return { at, remove: before.length - at - end, insert: after.slice(at, after.length - end) }
}
