
export type Icon = { name: string; inner: string; words: string }
type Data = Record<string, [string, string]>

/** Ikonerne er fra Lucide (ISC-licens, se LICENSE-lucide.txt). De hentes først ind, når de skal bruges. */
export const loadIcons = async (): Promise<Icon[]> => {
  const data = (await import('./icons.json')).default as unknown as Data
  return Object.entries(data).map(([name, [inner, words]]) => ({ name, inner, words: `${name.replace(/-/g, ' ')} ${words}` }))
}

/** Navnene er engelske, så almindelige danske ord bliver oversat. */
const DANISH: Record<string, string> = {
  adresse: 'map-pin|address', advarsel: 'alert|warning', aften: 'moon|sunset', alarm: 'alarm|siren|bell', analyse: 'analytics|chart', app: 'app|smartphone', arbejde: 'briefcase|work', arkiv: 'archive', avis: 'newspaper',
  barn: 'baby', batteri: 'battery', besked: 'message', betaling: 'credit-card|payment', bil: 'car', billede: 'image|picture', biograf: 'clapperboard|film', blad: 'leaf', blomst: 'flower', blyant: 'pencil', bog: 'book', brand: 'flame|fire', bruger: 'user', brugere: 'users', by: 'city|building', bygning: 'building', bus: 'bus', båd: 'ship|sailboat',
  chat: 'message|chat', computer: 'laptop|computer|monitor', cykel: 'bike', dag: 'sun|day', dato: 'calendar', data: 'database|data', del: 'share', deling: 'share', diagram: 'chart', dokument: 'file|document', dollar: 'dollar', download: 'download', drik: 'cup|drink', dyr: 'paw|animal', dør: 'door',
  eksamen: 'graduation', energi: 'zap|energy', fabrik: 'factory', familie: 'users|family', fejl: 'bug|error|circle-x', ferie: 'palmtree|luggage', film: 'film|video', fil: 'file', find: 'search', flag: 'flag', fly: 'plane', folk: 'users|people', forbindelse: 'link|network|connection', fordele: 'thumbs-up|circle-check', forskning: 'microscope|flask', fremtid: 'rocket|telescope', frugt: 'apple|cherry|fruit', fugl: 'bird', færdig: 'check|flag', forbud: 'ban',
  gave: 'gift', glad: 'smile', globus: 'globe', graf: 'chart', gruppe: 'users|group', grøn: 'leaf|sprout', hjem: 'house|home', hjerne: 'brain', hjerte: 'heart', hjælp: 'help|life-buoy|circle-question', hund: 'dog', hus: 'house|home', håndtryk: 'handshake', hospital: 'hospital', højttaler: 'speaker|volume|megaphone', hurtig: 'zap|gauge|rabbit',
  ide: 'lightbulb', idé: 'lightbulb', ild: 'flame', indkøb: 'shopping', indstillinger: 'settings|sliders', information: 'info', internet: 'globe|wifi', is: 'ice-cream|snowflake', ja: 'check', job: 'briefcase', jord: 'earth|globe', kaffe: 'coffee', kage: 'cake', kalender: 'calendar', kamera: 'camera', kat: 'cat', klima: 'cloud-sun|thermometer|earth', klokke: 'clock|bell', kniv: 'utensils|knife', kode: 'code', kommune: 'landmark|building', kommentar: 'message|comment', kontor: 'building|briefcase', kontrakt: 'file-signature|signature', kop: 'cup|coffee', kort: 'map|card', krone: 'crown', kunde: 'user|customer', kunst: 'palette|brush', kurv: 'shopping-basket|chart', kæde: 'link', køkken: 'cooking|utensils', kærlighed: 'heart',
  lampe: 'lamp|lightbulb', land: 'flag|globe', ledelse: 'crown|user-star|briefcase', leder: 'crown|user', lim: 'paperclip', link: 'link', liste: 'list', lufthavn: 'plane', lyd: 'volume|audio', lyn: 'zap', lys: 'sun|lightbulb', læge: 'stethoscope', lærer: 'school|presentation', læring: 'graduation|book|school', lås: 'lock', løb: 'footprints',
  mad: 'utensils|food|pizza', mail: 'mail', mappe: 'folder', marked: 'store|trending', maskine: 'cog|factory', medarbejder: 'user|id-card|briefcase', medicin: 'pill', menneske: 'user|person', mikrofon: 'mic', miljø: 'leaf|recycle|tree', mobil: 'smartphone', musik: 'music', møde: 'users|presentation|calendar', mål: 'target|goal', måne: 'moon', målgruppe: 'users|target', nat: 'moon', natur: 'tree|leaf|mountain', nej: 'x|ban', netværk: 'network', noter: 'notebook|sticky-note', nyhed: 'newspaper', nøgle: 'key', nål: 'pin',
  offentlig: 'landmark', olie: 'fuel|droplet', opgave: 'clipboard|list-checks|task', opsætning: 'settings', oversigt: 'layout|list', overskud: 'trending-up|coins', papir: 'file|paper', pause: 'pause|coffee', penge: 'banknote|coins|money', person: 'user', pil: 'arrow', plan: 'map|clipboard|calendar', plante: 'sprout|leaf', plus: 'plus', politi: 'siren|shield|badge', post: 'mail', pris: 'tag|price', problem: 'alert|warning|puzzle', proces: 'workflow|git|repeat', projekt: 'folder|kanban|clipboard', præsentation: 'presentation|projector', puslespil: 'puzzle', penalhus: 'pencil|ruler', pære: 'lightbulb',
  raket: 'rocket', regler: 'scale|gavel|book', regn: 'cloud-rain|umbrella', rejse: 'plane|luggage|map', ret: 'scale|gavel', rette: 'pencil', risiko: 'alert|shield', robot: 'bot|robot', rygsæk: 'backpack', saks: 'scissors', salg: 'shopping|store|trending', samarbejde: 'handshake|users', samtale: 'messages|message', server: 'server', sikkerhed: 'shield|lock', skib: 'ship', skole: 'school|graduation', skov: 'trees|tree', skraldespand: 'trash', skrive: 'pen|pencil', sky: 'cloud', skærm: 'monitor|screen', sol: 'sun', spil: 'gamepad|dices', spørgsmål: 'help|circle-question', sport: 'dumbbell|trophy|volleyball', sprog: 'languages', start: 'play|rocket|flag', stjerne: 'star', stop: 'octagon|hand|square', strøm: 'plug|zap', studerende: 'graduation|backpack', støj: 'volume', succes: 'trophy|party|circle-check', sundhed: 'heart-pulse|stethoscope', svar: 'message|reply', sygehus: 'hospital', søg: 'search', søgning: 'search', sne: 'snowflake',
  tal: 'hash|calculator|binary', tale: 'mic|speech|message', tanke: 'brain|thought|lightbulb', team: 'users', teknologi: 'cpu|chip', telefon: 'phone|smartphone', test: 'flask|test|clipboard-check', tid: 'clock|timer|hourglass', tidslinje: 'timeline|history', tog: 'train', trappe: 'stairs|steps', trin: 'footprints|steps|list-ordered', træ: 'tree', træning: 'dumbbell', tryghed: 'shield|heart', trekant: 'triangle', tegning: 'pencil|brush|palette', udvikling: 'trending-up|code|sprout', ulempe: 'thumbs-down', undervisning: 'presentation|school', ur: 'watch|clock', uge: 'calendar', uddannelse: 'graduation|school', vand: 'droplet|waves|water', varme: 'thermometer|flame|heater', vej: 'route|road|signpost', vejr: 'cloud-sun|weather', ven: 'users|heart', verden: 'globe|earth', video: 'video|film', viden: 'book|brain|library', vigtigt: 'alert|star', vind: 'wind', vindue: 'app-window', virksomhed: 'building|briefcase', vækst: 'trending-up|sprout', værktøj: 'wrench|hammer|tool', vægt: 'scale|weight', øje: 'eye', økonomi: 'coins|chart|piggy', øl: 'beer', øre: 'ear', år: 'calendar', æble: 'apple', æg: 'egg',
}

/** Først ikoner, hvor navnet passer, og så dem, hvor det kun er et af søgeordene. */
export function searchIcons(icons: Icon[], query: string, limit = 240): Icon[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return POPULAR.flatMap((name) => icons.find((i) => i.name === name) ?? [])
  const wanted = words.map((w) => {
    const known = DANISH[w] ?? (w.length > 2 ? Object.entries(DANISH).filter(([k]) => k.startsWith(w)).map(([, v]) => v).join('|') : '')
    return [w, ...known.split('|').filter(Boolean)]
  })
  const score = (icon: Icon) => {
    let sum = 0
    for (const options of wanted) {
      const best = Math.max(...options.map((o) => {
        const parts = icon.name.split('-')
        if (icon.name === o) return 10
        if (icon.name.startsWith(`${o}-`) || (o.includes('-') && icon.name.includes(o))) return 7
        if (parts.includes(o)) return 6
        if (parts.some((p) => p.startsWith(o))) return 4
        return new RegExp(`(^|\\s)${o.replace(/[^\wæøåé-]/g, '')}`).test(icon.words) ? 2 : 0
      }))
      if (!best) return 0
      sum += best
    }
    return sum
  }
  return icons.map((icon) => [icon, score(icon)] as const).filter(([, s]) => s).sort((a, b) => b[1] - a[1] || a[0].name.length - b[0].name.length).slice(0, limit).map(([icon]) => icon)
}
const POPULAR = 'check x plus minus arrow-right arrow-up-right star heart user users user-round building-2 house briefcase graduation-cap school lightbulb target flag trophy rocket zap flame clock calendar timer hourglass mail message-circle messages-square phone smartphone laptop monitor globe map-pin map search settings wrench shield shield-check lock key eye thumbs-up thumbs-down circle-help info triangle-alert circle-check circle-x trending-up trending-down chart-column chart-line chart-pie database file-text folder clipboard-list list-checks book-open brain bot cpu puzzle handshake heart-handshake megaphone mic volume-2 music camera image video play coins banknote credit-card shopping-cart gift leaf sprout tree-pine sun moon cloud droplet recycle car bike train-front plane coffee utensils stethoscope activity scale landmark'.split(' ')

export const iconHtml = (icon: Icon, size: number) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="position:absolute;margin:0;width:${size}px;height:${size}px">${icon.inner}</svg>`

