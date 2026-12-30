/** Forstår rækkerne fra et spørgeskema og tæller svarene op. Her bliver intet tolket, kun talt. */

export type Cell = string | number | boolean | null
export type Kind = 'bars' | 'columns' | 'split' | 'stacked' | 'number'
export type View = {
  kind: Kind
  unit: 'percent' | 'count'
  showTitle: boolean
  showN: boolean
  /** Farve på diagrammet. Tom betyder, at den vælges efter slidet. */
  color: string
  /** Det svar, der skal stå frem, eller -1. */
  highlight: number
}
export type Question = {
  /** Spørgsmålet, som det står i filen. Bruges til at finde det igen, når der kommer flere svar. */
  key: string
  title: string
  type: 'single' | 'multi' | 'scale' | 'matrix' | 'number' | 'values'
  labels: string[]
  counts: number[]
  n: number
  /** Svarene har en rækkefølge, fx enig til uenig. */
  ordered: boolean
  /** Hvor skalaen vender, fx mellem enig og uenig. Uden er -1. */
  middle: number
  /** Kun matrix: ét tal pr. svar for hvert udsagn. */
  items?: string[]
  table?: number[][]
  ns?: number[]
  /** Kun matrix: de spørgsmål, den er samlet af. */
  parts?: Question[]
  split?: boolean
  view: View
}
export type Skipped = { title: string; why: 'person' | 'text' | 'empty' | 'other' }
export type Analysis = { answers: number; questions: Question[]; skipped: Skipped[] }

const norm = (text: string) => text.toLowerCase().replace(/[.:;!?"'’]/g, '').replace(/\s+/g, ' ').trim()
export const clean = (value: string) => value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()

// ---------- Kolonner, der ikke er spørgsmål ----------

const PERSON = /^(id|nr\.?|respondent ?id|response ?id|svar ?id|besvarelses ?id|collector ?id|navn|name|fornavn|efternavn|first name|last name|fulde navn|full name|dit navn|e-?mail.*|mail|mailadresse|din (e-?)?mail.*|telefon.*|mobil(nummer|nr)?|phone.*|cpr.*|ip(-| )?(adresse|address)?|brugernavn|username|adresse|address|custom data.*)$/
const SYSTEM = /^(starttidspunkt|sluttidspunkt|fuldførelsestidspunkt|færdiggørelsestidspunkt|start ?time|completion ?time|last modified time|tidspunkt for seneste ændring|tidsstempel|timestamp|start ?date|end ?date|date (created|modified)|dato|sprog|language|samlet antal point|total points|kvizfeedback|quiz feedback|score|(point|points|feedback) ?[–-].*)$/
const isDate = (v: Cell) => typeof v === 'string' && (v === 'dato:' || /^\d{4}-\d\d-\d\d([ T]\d\d:\d\d.*)?$/.test(v) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}([ ,]+\d{1,2}[:.]\d\d.*)?$/.test(v))

// ---------- Rækkefølger ----------

type Scale = { id: string; labels: string[]; middle: number }
const pair = (yes: string, no: string, strongest: string[] = ['helt', 'meget', 'fuldt ud', 'fuldstændig', 'yderst', 'særdeles']): Scale => {
  const mild = ['overvejende', 'delvist', 'delvis', 'ret', 'noget', 'lidt', 'nogenlunde']
  const up = [...strongest.map((w) => `${w} ${yes}`), yes, ...mild.map((w) => `${w} ${yes}`)]
  const down = [...mild.map((w) => `${w} ${no}`).reverse(), no, ...strongest.map((w) => `${w} ${no}`).reverse()]
  const neutral = [`hverken ${yes} eller ${no}`, `hverken ${yes} eller u${yes}`, `hverken/eller`]
  return { id: yes, labels: [...up, ...neutral, ...down], middle: up.length }
}
const NEUTRAL = /^(hverken|neutral|neither|middel|midt|både ?\/ ?og|både og|ingen holdning)/
const SCALES: Scale[] = [
  pair('enig', 'uenig'), pair('tilfreds', 'utilfreds'), pair('tryg', 'utryg'), pair('god', 'dårlig'), pair('godt', 'dårligt'), pair('let', 'svær'), pair('let', 'svært'),
  pair('nemt', 'svært'), pair('vigtigt', 'ikke vigtigt'), pair('vigtig', 'ikke vigtig'), pair('sandsynligt', 'usandsynligt'), pair('relevant', 'irrelevant'), pair('positiv', 'negativ'), pair('positivt', 'negativt'),
  pair('brugbart', 'ubrugeligt'), pair('sikker', 'usikker'), pair('erfaren', 'uerfaren'),
  pair('agree', 'disagree', ['strongly', 'completely']), pair('satisfied', 'dissatisfied', ['very', 'extremely']), pair('likely', 'unlikely', ['very', 'extremely']), pair('easy', 'difficult', ['very', 'extremely']),
  { id: 'grad', middle: -1, labels: ['i meget høj grad', 'i høj grad', 'i nogen grad', 'i mindre grad', 'i lav grad', 'i ringe grad', 'i meget lav grad', 'slet ikke'] },
  { id: 'mængde', middle: -1, labels: ['rigtig meget', 'meget', 'en del', 'noget', 'lidt', 'meget lidt', 'slet ikke', 'intet', 'ingen'] },
  { id: 'hyppighed', middle: -1, labels: ['altid', 'flere gange om dagen', 'flere gange dagligt', 'hver dag', 'dagligt', 'daglig', 'dagligt eller næsten dagligt', 'næsten dagligt', 'næsten hver dag', 'næsten altid', 'meget ofte', 'ofte', 'flere gange om ugen', 'et par gange om ugen', 'ugentligt', 'ugentlig', 'en gang om ugen', '1 gang om ugen', 'flere gange om måneden', 'et par gange om måneden', 'månedligt', 'månedlig', 'en gang om måneden', '1 gang om måneden', '1-3 gange i alt', 'jævnligt', 'nogle gange', 'af og til', 'en gang imellem', 'engang imellem', 'sjældnere', 'sjældent', 'meget sjældent', 'næsten aldrig', 'har prøvet det', 'aldrig'] },
  { id: 'frequency', middle: -1, labels: ['always', 'daily', 'very often', 'often', 'weekly', 'monthly', 'sometimes', 'occasionally', 'rarely', 'seldom', 'never'] },
  { id: 'kendskab', middle: -1, labels: ['meget godt kendskab', 'godt kendskab', 'nogenlunde kendskab', 'noget kendskab', 'lidt kendskab', 'begrænset kendskab', 'meget lidt kendskab', 'meget begrænset kendskab', 'intet kendskab', 'ingen kendskab'] },
  { id: 'niveau', middle: -1, labels: ['ekspert', 'meget højt', 'højt', 'øvet', 'middel', 'let øvet', 'lavt', 'begynder', 'meget lavt', 'ingen erfaring'] },
  { id: 'ja', middle: -1, labels: ['ja', 'yes', 'ja, helt sikkert', 'ja, måske', 'delvist', 'til dels', 'måske', 'maybe', 'nej', 'no'] },
  { id: 'dage', middle: -1, labels: ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'] },
  { id: 'måneder', middle: -1, labels: ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'] },
]
const LAST = /^(ved ikke|ved det ikke|jeg ved det ikke|ikke relevant|ønsker ikke at (svare|oplyse).*|vil ikke (svare|oplyse).*|andet.*|andre.*|other.*|don'?t know|not applicable|n\/?a|prefer not.*|kan ikke huske.*|husker ikke.*|ingen af.*|intet af.*|none of.*)$/
const last = (label: string) => LAST.test(norm(label))

/** "18-24 år", "Under 18", "65+" og "1 - Meget enig". */
function leading(label: string): number | null {
  const text = norm(label).replace(/(\d)[. ](?=\d{3}(\D|$))/g, '$1')
  const number = text.match(/\d+([.,]\d+)?/)
  if (!number || number.index! > 14) return null
  const value = Number(number[0].replace(',', '.'))
  if (/^(under|mindre end|op til|færre end|less than|below|<)/.test(text)) return value - 0.5
  if (/^(over|mere end|more than|above|>)/.test(text)) return value + 0.5
  return number.index! <= 1 || /^(mellem|fra|ca|omkring|from|between) /.test(text) ? value : null
}

type Order = { labels: string[]; ordered: boolean; middle: number; scale: string }
function order(labels: string[], count: (label: string) => number): Order {
  const main = labels.filter((l) => !last(l))
  const rest = labels.filter(last)
  const done = (sorted: string[], scale: string, split: (label: string) => number): Order => {
    const flip = sorted.findIndex((l) => split(l) >= 0)
    const both = flip > 0 && flip < sorted.length && sorted.some((l) => split(l) > 0)
    return { labels: [...sorted, ...rest], ordered: true, middle: both ? flip : -1, scale }
  }
  if (main.length > 1) {
    for (const scale of SCALES) {
      const place = (l: string) => {
        const told = norm(l).replace(/é/g, 'e').replace(/^(cirka|ca) /, '')
        const whole = scale.labels.indexOf(told)
        const at = whole >= 0 ? whole : scale.labels.indexOf(told.replace(/^\d+ ?[-–)] ?/, ''))
        return at >= 0 ? at : NEUTRAL.test(norm(l)) && scale.middle >= 0 ? scale.middle + 0.5 : -1
      }
      if (main.every((l) => place(l) >= 0)) {
        const neutral = scale.middle + 0.001
        return done([...main].sort((a, b) => place(a) - place(b)), scale.id, (l) => {
          if (scale.middle < 0) return -1
          if (NEUTRAL.test(norm(l))) return 0
          return place(l) >= neutral ? 1 : -1
        })
      }
    }
    const numbers = main.map(leading)
    if (numbers.every((x) => x !== null) && new Set(numbers).size === main.length) {
      return { labels: [...[...main].sort((a, b) => leading(a)! - leading(b)!), ...rest], ordered: true, middle: -1, scale: 'tal' }
    }
  }
  return { labels: [...main.sort((a, b) => count(b) - count(a) || a.localeCompare(b, 'da')), ...rest.sort((a, b) => count(b) - count(a))], ordered: false, middle: -1, scale: '' }
}

// ---------- Tal ----------

export function toNumber(value: Cell): number | null {
  if (typeof value === 'number') return value
  if (typeof value !== 'string') return null
  const text = value.replace(/\s|kr\.?|%/gi, '')
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) return Number(text.replace(/\./g, '').replace(',', '.'))
  if (/^-?\d+([.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'))
  return null
}
export const format = (value: number, digits = 1) => value.toLocaleString('da-DK', { maximumFractionDigits: digits })

/** Runde intervaller, så aldre og beløb kan ses som fordeling. */
function bins(values: number[]) {
  const low = Math.min(...values)
  const high = Math.max(...values)
  const rough = (high - low) / 6 || 1
  const power = 10 ** Math.floor(Math.log10(rough))
  let step = [1, 2, 5, 10].map((s) => s * power).find((s) => s >= rough)!
  const whole = values.every(Number.isInteger)
  if (whole) step = Math.max(1, Math.round(step))
  const labels: string[] = []
  const counts: number[] = []
  for (let from = Math.floor(low / step) * step; from <= high; from = Math.round((from + step) * 1e6) / 1e6) {
    const to = from + step
    labels.push(whole ? (step === 1 ? format(from) : `${format(from)}–${format(to - 1)}`) : `${format(from, 2)}–${format(to, 2)}`)
    counts.push(values.filter((v) => v >= from && v < to).length)
  }
  return { labels, counts }
}

// ---------- Én kolonne ----------

const MOST = 12
/** Står det i spørgsmålet, at man vælger svar, er det ikke fritekst, heller ikke når få har svaret, og alle svarer forskelligt. */
const CHOICE = /(vælge?|sæt|markér|marker|angiv) (gerne )?(\S+ )?(flere|et eller flere|ét eller flere|alle (der|som|de|det|relevante)|et svar|ét svar|kryds)|flere svar|select (all|one|multiple)|choose (all|one|multiple)|multiple answers|check all/i
type Column = { key: string; title: string; cells: Cell[] }
type Found = { question: Question; scale: string } | Skipped

const base = (key: string, title: string) => ({ key, title, ordered: false, middle: -1 })
function withView(q: Omit<Question, 'view'>): Question {
  const longest = Math.max(0, ...q.labels.map((l) => l.length))
  const kind: Kind = q.type === 'matrix' ? 'stacked'
    : q.type === 'number' ? 'columns'
      : q.labels.length === 2 && q.type === 'single' ? 'split'
        : (q.ordered || q.type === 'scale') && longest <= 12 && q.labels.length <= 11 ? 'columns' : 'bars'
  // Procenter af få svar lyder af mere, end de er.
  const unit = q.type === 'values' || q.n < 20 ? 'count' : 'percent'
  return { ...q, view: { kind, unit, showTitle: true, showN: q.type !== 'values', color: '', highlight: -1 } }
}

/** Slår sjældne svar sammen, så et diagram kan læses. */
function limit(labels: string[], counts: number[]) {
  if (labels.length <= MOST) return { labels, counts }
  const ranked = labels.map((_, i) => i).filter((i) => !last(labels[i])).sort((a, b) => counts[b] - counts[a])
  const keep = new Set([...ranked.slice(0, MOST - 1)])
  const gone = labels.map((_, i) => i).filter((i) => !keep.has(i))
  const left = labels.map((_, i) => i).filter((i) => keep.has(i))
  return {
    labels: [...left.map((i) => labels[i]), `Andre svar (${gone.length} slags)`],
    counts: [...left.map((i) => counts[i]), gone.reduce((sum, i) => sum + counts[i], 0)],
  }
}

function tokens(value: string, by: RegExp) {
  return [...new Set(value.split(by).map(clean).filter(Boolean))]
}

function multiple(texts: string[]): string[][] | null {
  if (texts.some((t) => t.includes(';'))) return texts.map((t) => tokens(t, /;/))
  // Google bruger komma, men et svar kan også selv indeholde komma. Kun svar, der går igen på kryds og tværs, bliver delt.
  const joined = texts.filter((t) => /, \S/.test(t))
  if (joined.length < Math.max(2, texts.length * 0.15)) return null
  const lists = texts.map((t) => tokens(t, /, (?=\p{Lu}|\d)/u))
  const parts = new Map<string, number>()
  for (const list of lists) for (const p of list) parts.set(p, (parts.get(p) ?? 0) + 1)
  const whole = new Set(texts).size
  const reused = [...parts.values()].filter((c) => c > 1).length
  return parts.size <= 15 && whole > parts.size && reused >= parts.size * 0.6 ? lists : null
}

function column({ key, title, cells }: Column): Found {
  const values = cells.filter((c) => c !== null && c !== '')
  const n = values.length
  const name = norm(title)
  if (!n) return { title, why: 'empty' }
  if (PERSON.test(name) || values.filter((v) => typeof v === 'string' && /^\S+@\S+\.\S+$/.test(v)).length > n * 0.5) return { title, why: 'person' }
  if (SYSTEM.test(name) || values.filter(isDate).length > n * 0.8) return { title, why: 'other' }

  const numbers = values.map(toNumber)
  if (numbers.every((v): v is number => v !== null)) {
    const distinct = [...new Set(numbers)].sort((a, b) => a - b)
    if (n > 5 && distinct.length === n && numbers.every((v, i) => !i || v === numbers[i - 1] + 1)) return { title, why: 'person' }
    const low = distinct[0]
    const high = distinct.at(-1)!
    if (distinct.every(Number.isInteger) && low >= 0 && high <= 10) {
      // Står skalaen i spørgsmålet, fx "(0-10)", bruges den. Ellers fra 1 til det højeste svar.
      const told = title.match(/(\d+)\s*(?:-|–|til|to)\s*(\d+)/)?.slice(1).map(Number)
      const fits = told && told[0] <= low && told[0] <= 1 && told[1] >= high && told[1] <= 10
      const start = fits ? told[0] : Math.min(low, 1)
      const end = fits ? told[1] : high
      const labels = Array.from({ length: end - start + 1 }, (_, i) => String(start + i))
      return { scale: 'tal', question: withView({ ...base(key, title), type: 'scale', labels, counts: labels.map((l) => numbers.filter((v) => v === Number(l)).length), n, ordered: true }) }
    }
    if (distinct.length <= 8) {
      return { scale: '', question: withView({ ...base(key, title), type: 'number', labels: distinct.map((v) => format(v, 2)), counts: distinct.map((d) => numbers.filter((v) => v === d).length), n, ordered: true }) }
    }
    return { scale: '', question: withView({ ...base(key, title), type: 'number', ...bins(numbers), n, ordered: true }) }
  }

  const texts = values.map((v) => clean(typeof v === 'boolean' ? (v ? 'Ja' : 'Nej') : typeof v === 'number' ? format(v, 4) : v as string))
  const several = multiple(texts)
  const lists = several ?? texts.map((t) => [t])
  const count = new Map<string, number>()
  const spelled = new Map<string, string>()
  for (const list of lists) for (const item of list) {
    const id = norm(item)
    if (!spelled.has(id)) spelled.set(id, item)
    const label = spelled.get(id)!
    count.set(label, (count.get(label) ?? 0) + 1)
  }
  const distinct = [...count.keys()]
  const length = distinct.reduce((sum, l) => sum + l.length, 0) / distinct.length
  const once = distinct.filter((l) => count.get(l) === 1).length
  if (!several && !(CHOICE.test(title) && length <= 90) && ((distinct.length > MOST && once > distinct.length * 0.6) || (length > 45 && once > distinct.length * 0.6) || (n >= 4 && distinct.length === n && length > 14))) {
    return { title, why: 'text' }
  }
  const sorted = order(distinct, (l) => count.get(l)!)
  const short = limit(sorted.labels, sorted.labels.map((l) => count.get(l)!))
  return {
    scale: sorted.scale,
    question: withView({ ...base(key, title), type: several ? 'multi' : 'single', ...short, n, ordered: sorted.ordered && !several && short.labels.length === sorted.labels.length, middle: several ? -1 : sorted.middle }),
  }
}

// ---------- Matrix ----------

const TITLES: Record<string, string> = { enig: 'Enighed', agree: 'Enighed', tilfreds: 'Tilfredshed', satisfied: 'Tilfredshed', tryg: 'Tryghed', grad: 'I hvilken grad', hyppighed: 'Hvor ofte', frequency: 'Hvor ofte' }

function together(key: string, title: string, parts: Question[], names: string[]): Question {
  const count = new Map<string, number>()
  for (const p of parts) p.labels.forEach((l, i) => count.set(l, (count.get(l) ?? 0) + p.counts[i]))
  // Samme svar kan være skrevet med stort og småt.
  const ids = new Map([...count.keys()].reverse().map((l) => [norm(l), l]))
  const sorted = order([...ids.values()], (l) => count.get(l) ?? 0)
  const table = parts.map((p) => sorted.labels.map((l) => p.labels.reduce((sum, x, i) => sum + (norm(x) === norm(l) ? p.counts[i] : 0), 0)))
  return withView({
    key, title, type: 'matrix', labels: sorted.labels, counts: sorted.labels.map((_, i) => table.reduce((sum, row) => sum + row[i], 0)),
    n: Math.max(...parts.map((p) => p.n)), ordered: sorted.ordered, middle: sorted.middle, items: names, table, ns: parts.map((p) => p.n), parts,
  })
}

// ---------- Hele arket ----------

const empty = (c: Cell | undefined) => c === null || c === undefined || c === ''

/** Et ark, hvor tallene allerede er talt op: navne i første kolonne og tal i resten. */
function summary(headers: string[], rows: Cell[][]): Question[] | null {
  if (rows.length < 2 || rows.length > 40 || headers.length < 2 || headers.length > 13) return null
  const names = rows.map((r) => (typeof r[0] === 'string' ? clean(r[0]) : ''))
  if (names.some((x) => !x || isDate(x)) || new Set(names).size !== names.length || PERSON.test(norm(headers[0]))) return null
  const total = names.map((x) => /^(i alt|total|sum|samlet)$/.test(norm(x)))
  const keep = rows.filter((_, i) => !total[i])
  const columns = headers.slice(1).map((_, c) => keep.map((r) => toNumber(r[c + 1])))
  if (!columns.length || !columns.every((col) => col.every((v) => v !== null)) || keep.length < 2) return null
  const labels = names.filter((_, i) => !total[i])
  return columns.map((col, c) => withView({
    ...base(headers[c + 1], headers[c + 1]), type: 'values', labels, counts: col as number[], n: labels.length, ordered: order(labels, () => 0).ordered,
  }))
}

export function analyze(input: Cell[][]): Analysis {
  const rows = input.filter((r) => r.some((c) => !empty(c)))
  if (rows.length < 2) return { answers: 0, questions: [], skipped: [] }
  const width = Math.max(...rows.map((r) => r.length))
  const filled = rows.slice(0, 12).map((r) => r.filter((c) => !empty(c)).length)
  const most = Math.max(...filled)
  const head = Math.max(0, filled.findIndex((f) => f >= Math.max(1, most * 0.6)))
  const first = Array.from({ length: width }, (_, i) => (empty(rows[head][i]) ? '' : clean(String(rows[head][i]))))
  const second = rows[head + 1] ?? []

  // SurveyMonkey har to rækker: spørgsmålet over den første kolonne og svarene under.
  const double = first.some((h, i) => i > 0 && !h && typeof second[i] === 'string') && first.filter((h, i) => !h && !empty(second[i])).length >= 2
  const body = rows.slice(head + (double ? 2 : 1))
  const used = new Map<string, number>()
  const unique = (key: string) => {
    const seen = (used.get(key) ?? 0) + 1
    used.set(key, seen)
    return seen > 1 ? `${key} (${seen})` : key
  }

  if (!double) {
    let wide = width
    while (wide && !first[wide - 1]) wide--
    const done = first.slice(0, wide).every(Boolean) ? summary(first.slice(0, wide), body) : null
    if (done) return { answers: 0, questions: done, skipped: [] }
  }

  const questions: Question[] = []
  const skipped: Skipped[] = []
  const cellsOf = (i: number) => body.map((r) => r[i] ?? null)
  let run: { scale: string; list: Question[] } = { scale: '', list: [] }
  const flush = () => {
    const { list, scale } = run
    run = { scale: '', list: [] }
    // Flere spørgsmål i træk med samme skala er næsten altid stillet som ét skema.
    if (list.length > 1) questions.push(together(`skema: ${list[0].key}`, `${TITLES[scale] ?? 'Samlet'}: ${list.length} spørgsmål`, list, list.map((q) => q.title)))
    else questions.push(...list)
  }

  for (let i = 0; i < width; i++) {
    const title = first[i]
    if (double && title) {
      let end = i + 1
      while (end < width && !first[end] && !empty(second[end])) end++
      const options = Array.from({ length: end - i }, (_, k) => clean(String(second[i + k] ?? '')))
      if (end - i > 1) {
        flush()
        const key = unique(title)
        const cells = options.map((_, k) => cellsOf(i + k))
        const chosen = cells.map((col, k) => col.filter((c) => !empty(c) && norm(String(c)) === norm(options[k])).length)
        const answered = body.filter((r) => r.slice(i, end).some((c) => !empty(c))).length
        const other = cells.map((col, k) => (last(options[k]) ? col.filter((c) => !empty(c)).length : 0))
        const pure = cells.every((col, k) => last(options[k]) || col.every((c) => empty(c) || norm(String(c)) === norm(options[k])))
        if (!answered) skipped.push({ title, why: 'empty' })
        else if (PERSON.test(norm(title)) || /kontakt|contact/.test(norm(title))) skipped.push({ title, why: 'person' })
        else if (pure) {
          const counts = chosen.map((c, k) => Math.max(c, other[k]))
          const sorted = order(options, (l) => counts[options.indexOf(l)])
          const total = body.filter((r) => options.filter((_, k) => !empty(r[i + k])).length > 1).length
          questions.push(withView({ ...base(key, title), type: total ? 'multi' : 'single', ...limit(sorted.labels, sorted.labels.map((l) => counts[options.indexOf(l)])), n: answered }))
        } else {
          const parts = options.map((o, k) => column({ key: `${key} [${o}]`, title: o, cells: cells[k] }))
          const good = parts.flatMap((p) => ('question' in p && ['single', 'scale'].includes(p.question.type) ? [p.question] : []))
          if (good.length > 1) questions.push(together(key, title, good, good.map((q) => q.title)))
          else if (good.length) questions.push({ ...good[0], title })
          else skipped.push({ title, why: 'text' })
        }
        i = end - 1
        continue
      }
    }
    if (!title) {
      if (cellsOf(i).some((c) => !empty(c))) skipped.push({ title: `Kolonne ${i + 1} uden navn`, why: 'other' })
      continue
    }

    // Google skriver "Spørgsmål [Udsagn]".
    const grid = title.match(/^(.*\S)\s*\[(.+)\]$/)
    if (grid) {
      let end = i
      const names: string[] = []
      while (end < width) {
        const m = first[end].match(/^(.*\S)\s*\[(.+)\]$/)
        if (!m || m[1] !== grid[1]) break
        names.push(m[2])
        end++
      }
      if (end - i > 1) {
        flush()
        const parts = names.map((name, k) => column({ key: first[i + k], title: name, cells: cellsOf(i + k) }))
        const good = parts.flatMap((p) => ('question' in p && ['single', 'scale'].includes(p.question.type) ? [p.question] : []))
        if (good.length > 1 && new Set(good.flatMap((q) => q.labels.map(norm))).size <= 11) questions.push(together(unique(grid[1]), grid[1], good, good.map((q) => q.title)))
        else for (const p of parts) 'question' in p ? questions.push({ ...p.question, title: `${grid[1]}: ${p.question.title}` }) : skipped.push(p)
        i = end - 1
        continue
      }
    }

    const found = column({ key: unique(title), title, cells: cellsOf(i) })
    if (!('question' in found)) {
      if (found.why !== 'other' && found.why !== 'person') flush()
      skipped.push(found)
      continue
    }
    const { question, scale } = found
    const groups = question.type === 'single' && question.ordered && !!scale && !['tal', 'ja', 'dage', 'måneder'].includes(scale)
    if (!groups || (run.scale && run.scale !== scale)) flush()
    if (groups) run = { scale, list: [...run.list, question] }
    else questions.push(question)
  }
  flush()
  return { answers: body.length, questions, skipped }
}

// ---------- Biblioteket ----------

export type Dataset = {
  id: string
  title: string
  path: string
  sheet: string
  modified: number
  read: number
  answers: number
  questions: Question[]
  skipped: Skipped[]
}

/** Nye tal, men de titler og det udseende, der er valgt før. */
export function refresh(old: Dataset, next: Analysis): { questions: Question[]; missing: string[] } {
  const before = new Map(old.questions.map((q) => [q.key, q]))
  const questions = next.questions.map((q) => {
    const was = before.get(q.key)
    if (!was) return q
    // Et valgt svar skal være det samme svar, også når rækkefølgen er en anden.
    const highlight = was.view.highlight < 0 ? -1 : q.labels.indexOf(was.labels[was.view.highlight])
    const renamed = was.title !== was.key && !was.key.startsWith('skema: ') ? was.title : was.type === 'matrix' && q.type === 'matrix' ? was.title : q.title
    return { ...q, title: renamed, split: was.split, view: { ...was.view, kind: kinds(q).includes(was.view.kind) ? was.view.kind : q.view.kind, highlight } }
  })
  const now = new Set(next.questions.map((q) => q.key))
  return { questions, missing: old.questions.filter((q) => !now.has(q.key)).map((q) => q.title) }
}

/** De diagrammer, der giver mening for spørgsmålet. */
export function kinds(q: Pick<Question, 'type' | 'labels'>): Kind[] {
  if (q.type === 'matrix') return ['stacked']
  if (q.type === 'values') return ['bars', 'columns']
  const list: Kind[] = q.labels.length <= 12 ? ['bars', 'columns'] : ['bars']
  // En delt bjælke viser en helhed. Det er flervalg ikke, for summen går over 100 %.
  if (q.type !== 'multi' && q.labels.length <= 6) list.push('split')
  return [...list, 'number']
}

/** Det, der vises i listen. Et skema kan være delt op i sine enkelte spørgsmål. */
export const listed = (set: Dataset): Question[] => set.questions.flatMap((q) => (q.split && q.parts ? q.parts : [q]))
