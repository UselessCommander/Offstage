import { invoke } from '@tauri-apps/api/core'
import { emitTo, once } from '@tauri-apps/api/event'

export type Layout = {
  texts: { text: string; x: number; y: number; w: number; size: number }[]
  links: { url: string; x: number; y: number; w: number; h: number }[]
}
/** `picture` er en data-URL. Kan der ikke tages et billede, står grunden der i stedet. */
export type Shot = { problems: string[]; layout: Layout; picture: string }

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

let busy: Promise<unknown> = Promise.resolve()

/** Åbner vinduet uden for skærmen. Eksport og AI deler det, så de venter på hinanden. */
export function withCamera<T>(large: boolean, work: (shoot: (url: string) => Promise<Shot>) => Promise<T>): Promise<T> {
  const run = busy.then(async () => {
    try {
      await reply('snapshot-open', () => invoke('snapshot_open', { large }), 15)
      return await work(async (url) => {
        const { problems, layout } = await reply<Omit<Shot, 'picture'>>('snapshot-ready', () => emitTo('snapshot', 'snapshot-show', url), 20)
        return { problems, layout, picture: await invoke<string>('snapshot_take', { large }).catch((e) => String(e)) }
      })
    } finally {
      await invoke('snapshot_close')
    }
  })
  busy = run.catch(() => {})
  return run
}
