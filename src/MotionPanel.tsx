import type { ReactNode } from 'react'
import type { CanvasApi, Info } from './Canvas'
import { Icon, type IconName, Tool } from './ui/Icon'

export const EFFECTS: [string, string, IconName, Keyframe[]][] = [
  ['none', 'Ingen', 'ban', []],
  ['fade', 'Ton frem', 'fade', [{ opacity: 0 }, {}]],
  ['fly', 'Flyv ind', 'fly', [{ translate: '-46px 0' }, {}]],
  ['slide', 'Glid ind', 'glide', [{ opacity: 0, translate: '-14px 0' }, {}]],
  ['zoom', 'Voks', 'grow', [{ opacity: 0, scale: '.3' }, {}]],
  ['shrink', 'Skrump', 'shrink', [{ opacity: 0, scale: '2' }, {}]],
  ['bounce', 'Hop', 'bounce', [{ opacity: 0, scale: '.2' }, { scale: '1.3', offset: 0.55 }, { scale: '.85', offset: 0.78 }, {}]],
  ['spin', 'Drej ind', 'spin', [{ opacity: 0, rotate: '-220deg', scale: '.4' }, {}]],
  ['flip', 'Vip op', 'flip', [{ transform: 'rotateX(-90deg)' }, {}]],
  ['wipe', 'Tegn frem', 'wipe', [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }]],
  ['blur', 'Skarphed', 'blur', [{ opacity: 0, filter: 'blur(6px)' }, {}]],
]
const LOOPS: [string, string, IconName, Keyframe[]][] = [
  ['', 'Ingen', 'ban', []],
  ['pulse', 'Pulsér', 'pulse', [{}, { scale: '1.25' }, {}]],
  ['float', 'Svæv', 'float', [{}, { translate: '0 -6px' }, {}]],
  ['shake', 'Ryst', 'shake', [{}, { rotate: '-14deg' }, { rotate: '14deg' }, { rotate: '-9deg' }, {}]],
  ['spin', 'Drej rundt', 'around', [{ rotate: '0deg' }, { rotate: '360deg' }]],
  ['blink', 'Blink', 'blink', [{}, { opacity: 0.15 }, {}]],
]
export const effectName = (id: string) => id === 'code' ? 'Kode' : EFFECTS.find(([e]) => e === id)?.[1] ?? 'Bevægelse'
export const loopName = (id: string) => LOOPS.find(([e]) => e === id)?.[1] ?? ''
const SIDES: [string, string, IconName][] = [['left', 'Fra venstre', 'arrowRight'], ['right', 'Fra højre', 'arrowLeft'], ['top', 'Oppefra', 'arrowDown'], ['bottom', 'Nedefra', 'arrowUp']]

/** Ikonet viser selv bevægelsen, når musen er over det. */
function Tiles({ items, value, label, onPick }: { items: typeof EFFECTS; value: string; label: string; onPick: (id: string) => void }) {
  return (
    <div className="effects" role="group" aria-label={label}>
      {items.map(([id, name, icon, frames]) => (
        <button key={id} aria-pressed={value === id} onClick={() => onPick(id)}
          onPointerEnter={(e) => { if (frames.length) e.currentTarget.querySelector('.icon')?.animate(frames, { duration: 620, easing: 'cubic-bezier(.2,.7,.2,1)' }) }}>
          <Icon name={icon} size={20} />{name}
        </button>
      ))}
    </div>
  )
}

export function MotionPanel({ info, canvas, number, section }: {
  info: Info
  canvas: () => CanvasApi | null
  number: (props: { label: string; value: number; onChange: (v: number) => void; step: number; min: number; max: number; unit: string }) => ReactNode
  section: (title: string, children: ReactNode) => ReactNode
}) {
  const { motion } = info
  const send = (part: Record<string, unknown>) => canvas()?.send('step', part)
  const moving = !['none', 'code'].includes(motion.effect)
  return (
    <>
      {section('Sådan kommer det frem', (
        <>
          {motion.effect === 'code' && <p className="muted">Koden på elementet starter ved det her klik.</p>}
          <Tiles label="Bevægelse" items={EFFECTS} value={motion.effect} onPick={(effect) => send({ effect })} />
          {['fly', 'slide', 'wipe'].includes(motion.effect) && (
            <div className="line">
              <span>Retning</span>
              <div className="segment">
                {SIDES.map(([id, label, icon]) => <Tool key={id} icon={icon} label={label} pressed={motion.from === id} onClick={() => send({ from: id })} />)}
              </div>
            </div>
          )}
          <label className="line">
            <span>Hvornår</span>
            <select value={info.step < 0 ? 'mixed' : info.step} onChange={(e) => {
              const v = e.target.value
              send({ step: v === '0' ? null : /^\d+$/.test(v) ? Number(v) : v })
            }}>
              {info.step < 0 && <option value="mixed" disabled>Forskellige klik</option>}
              <option value={0}>Med slidet</option>
              {Array.from({ length: info.steps }, (_, i) => <option key={i} value={i + 1}>{info.step === i + 1 ? `Ved klik ${i + 1}` : `Sammen med klik ${i + 1}`}</option>)}
              <option value="new">Ved et nyt klik</option>
              {info.count > 1 && <option value="each">Ét klik til hver</option>}
            </select>
          </label>
          {moving && (
            <div className="pair">
              {number({ label: 'Tid', unit: 's', value: motion.time, step: 0.1, min: 0.1, max: 30, onChange: (time) => send({ time }) })}
              {number({ label: 'Vent', unit: 's', value: motion.wait, step: 0.1, min: 0, max: 30, onChange: (wait) => send({ wait }) })}
            </div>
          )}
          {info.parts && (info.step !== 0 || moving) && (
            <label className="check">
              <input type="checkbox" checked={info.parts === 'on'} onChange={(e) => send({ parts: e.target.checked })} />
              {info.chart ? 'Ét svar ad gangen' : 'Ét punkt ad gangen'}
            </label>
          )}
          {info.step > 0 && info.steps > 1 && (
            <div className="buttons">
              <button disabled={info.step === 1} onClick={() => send({ move: -1 })}><Icon name="up" />Tidligere</button>
              <button disabled={info.step === info.steps} onClick={() => send({ move: 1 })}><Icon name="arrowDown" />Senere</button>
            </div>
          )}
        </>
      ))}
      {section('Hele tiden', <Tiles label="Hele tiden" items={LOOPS} value={motion.loop} onPick={(loop) => send({ loop })} />)}
      {(moving || motion.loop) && section('', <button onClick={() => canvas()?.send('preview')}><Icon name="play" />Vis bevægelsen</button>)}
    </>
  )
}
