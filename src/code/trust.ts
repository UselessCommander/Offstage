import type { Code, Deck } from '../deck'

/** SHA-256. crypto.subtle svarer først senere, og her skal svaret bruges, mens der bliver tegnet. */
function sha256(text: string) {
  const bytes = new TextEncoder().encode(text)
  const size = ((bytes.length + 8) >> 6) + 1
  const words = new Uint32Array(size * 16)
  bytes.forEach((b, i) => { words[i >> 2] |= b << (24 - (i % 4) * 8) })
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8)
  words[size * 16 - 1] = bytes.length * 8
  const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  const h = START.slice()
  const w = new Uint32Array(64)
  for (let block = 0; block < size; block++) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[block * 16 + i]
      else {
        const [a, b] = [w[i - 15], w[i - 2]]
        w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10))
      }
    }
    let [a, b, c, d, e, f, g, k] = h
    for (let i = 0; i < 64; i++) {
      const one = (k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      ;[k, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0]
    }
    ;[a, b, c, d, e, f, g, k].forEach((v, i) => { h[i] = (h[i] + v) >>> 0 })
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('')
}
const primes = (() => {
  const found: number[] = []
  for (let n = 2; found.length < 64; n++) if (found.every((p) => n % p)) found.push(n)
  return found
})()
const fraction = (v: number) => ((v - Math.floor(v)) * 2 ** 32) >>> 0
const K = Uint32Array.from(primes.map((p) => fraction(Math.cbrt(p))))
const START = Uint32Array.from(primes.slice(0, 8).map((p) => fraction(Math.sqrt(p))))

const STORE = 'codeApproved'
const LIMIT = 4000
const marks = new WeakMap<Code, string>()
const markOf = (code: Code) => {
  let mark = marks.get(code)
  if (!mark) marks.set(code, mark = sha256(JSON.stringify([code.html, code.css, code.js])))
  return mark
}
const approved = new Set<string>((() => {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[] } catch { return [] }
})())

/** Kode, du selv har skrevet eller sagt ja til på den her computer. Ændres den af andre, er det en ny kode. */
export function approve(codes: Code[]) {
  let fresh = false
  for (const code of codes) {
    const mark = markOf(code)
    fresh ||= !approved.has(mark)
    approved.delete(mark)
    approved.add(mark)
  }
  if (!fresh) return
  const list = [...approved].slice(-LIMIT)
  try { localStorage.setItem(STORE, JSON.stringify(list)) } catch { /* gælder så kun, til appen lukker */ }
}
export const codesIn = (deck: Deck | null) => (deck?.slides ?? []).flatMap((s) => Object.values(s.codes ?? {}))
export const unknownIn = (deck: Deck | null) => codesIn(deck).filter((c) => (c.js.trim() || /<script|\son\w+\s*=|<iframe|javascript:/i.test(c.html)) && !approved.has(markOf(c)))
