const box = 'position:absolute;margin:0;'

/** Ting, der kan sættes ind på et slide. Tekst arver slidets egen stil. */
export const insertable = {
  heading: { html: `<h1 style="${box}width:1100px">Overskrift</h1>`, edit: true },
  body: { html: `<p style="${box}width:900px">Skriv din tekst her</p>`, edit: true },
} satisfies Record<string, { html: string; edit?: boolean }>

export const mediaTypes = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov', 'm4v']
export const isVideo = (path: string) => /\.(mp4|webm|mov|m4v)$/i.test(path)
export const mediaHtml = (path: string) =>
  isVideo(path) ? `<video src="${path}" controls playsinline style="${box}"></video>` : `<img src="${path}" alt="" style="${box}">`
