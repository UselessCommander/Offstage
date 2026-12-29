const box = 'position:absolute;margin:0;'

/** Ting, der kan sættes ind på et slide. Tekst arver slidets egen stil. */
export const insertable = {
  heading: { html: `<h1 style="${box}width:1100px">Overskrift</h1>`, edit: true },
  body: { html: `<p style="${box}width:900px">Skriv din tekst her</p>`, edit: true },
  rectangle: { html: `<div style="${box}width:480px;height:300px;background:#1f5c4a"></div>` },
  circle: { html: `<div style="${box}width:360px;height:360px;border-radius:50%;background:#e8a33d"></div>` },
  triangle: { html: `<div style="${box}width:380px;height:330px;clip-path:polygon(50% 0,100% 100%,0 100%);background:#1f5c4a"></div>` },
  line: { html: `<div style="${box}width:600px;height:6px;background:#1b211f"></div>` },
  arrow: { html: `<div style="${box}width:420px;height:90px;clip-path:polygon(0 38%,76% 38%,76% 0,100% 50%,76% 100%,76% 62%,0 62%);background:#1b211f"></div>` },
} satisfies Record<string, { html: string; edit?: boolean }>

export const mediaTypes = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov', 'm4v']
export const isVideo = (path: string) => /\.(mp4|webm|mov|m4v)$/i.test(path)
export const mediaHtml = (path: string) =>
  isVideo(path) ? `<video src="${path}" controls playsinline style="${box}"></video>` : `<img src="${path}" alt="" style="${box}">`
