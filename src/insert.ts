const box = 'position:absolute;margin:0;'

/** Ting, der kan sættes ind på et slide. Tekst arver slidets egen stil. */
export const insertable = {
  heading: { html: `<h1 style="${box}width:1100px">Overskrift</h1>`, edit: true },
  subheading: { html: `<h2 style="${box}width:1000px">Mellemoverskrift</h2>`, edit: true },
  list: { html: `<ul style="${box}width:900px;font-size:44px;line-height:1.5;padding-left:1.1em"><li style="font-size:inherit">Første punkt</li><li style="font-size:inherit">Andet punkt</li><li style="font-size:inherit">Tredje punkt</li></ul>` },
  numbers: { html: `<ol style="${box}width:900px;font-size:44px;line-height:1.5;padding-left:1.35em"><li style="font-size:inherit">Første trin</li><li style="font-size:inherit">Andet trin</li><li style="font-size:inherit">Tredje trin</li></ol>` },
  body: { html: `<p style="${box}width:900px">Skriv din tekst her</p>`, edit: true },
} satisfies Record<string, { html: string; edit?: boolean }>

export const mediaTypes = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a', 'wav', 'aac', 'ogg', 'flac']
export const audioTypes = mediaTypes.slice(-6)
export const isAudio = (path: string) => /\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(path)
export const isVideo = (path: string) => /\.(mp4|webm|mov|m4v)$/i.test(path)
export const mediaHtml = (path: string) =>
  isAudio(path) ? `<audio src="${path}" controls style="${box}width:640px;height:64px"></audio>` : isVideo(path) ? `<video src="${path}" controls playsinline style="${box}"></video>` : `<img src="${path}" alt="" style="${box}">`
