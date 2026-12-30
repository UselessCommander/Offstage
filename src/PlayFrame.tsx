import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { countSteps, type Deck, type Slide, stepUrl } from './deck'
import { Tool } from './ui/Icon'
import { SlideFrame } from './SlideFrame'

/** Afspil i editoren: som publikum ser det, også det, der først kommer frem ved et klik. */
export function PlayFrame({ deck, slide, onGo }: { deck: Deck; slide: Slide; onGo: (id: string) => void }) {
  const steps = countSteps(slide)
  const [step, setStep] = useState(0)
  useEffect(() => {
    // En knap i et importeret oplæg kan føre til et andet slide.
    const onMessage = (e: MessageEvent) => {
      if (e.data?.offstage === 'link') {
        const target = deck.slides.find((s) => s.id === e.data.slide)
        if (target) onGo(target.id)
        else if (/^https?:\/\//i.test(String(e.data.url ?? ''))) void invoke('prototype_try', { page: { url: e.data.url, width: 1440, height: 900 } }).catch(console.error)
      }
      if (e.data?.offstage !== 'own-go') return
      const target = deck.slides.find((s) => s.source === slide.source && s.own?.at === e.data.at)
      if (target) onGo(target.id)
    }
    addEventListener('message', onMessage)
    return () => removeEventListener('message', onMessage)
  }, [deck, slide.source, onGo])
  useEffect(() => {
    if (!steps) return
    const move = (key: string) => {
      const by = /^(ArrowRight|PageDown| )$/.test(key) ? 1 : /^(ArrowLeft|PageUp)$/.test(key) ? -1 : 0
      if (by) setStep((s) => Math.max(0, Math.min(steps, s + by)))
      return !!by
    }
    const onKey = (e: KeyboardEvent) => {
      if (!(e.target as HTMLElement).closest?.('input, textarea, select, button') && move(e.key)) e.preventDefault()
    }
    const onMessage = (e: MessageEvent) => { if (e.data?.offstage === 'key') move(String(e.data.key)) }
    addEventListener('keydown', onKey)
    addEventListener('message', onMessage)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('message', onMessage)
    }
  }, [steps])
  return (
    <>
      <SlideFrame url={stepUrl(deck, slide)} title="Valgt slide" step={step} />
      {steps > 0 && (
        <div className="play">
          <Tool icon="left" label="Et klik tilbage" disabled={!step} onClick={() => setStep(step - 1)} />
          <span>Klik {step} af {steps}</span>
          <Tool icon="right" label="Næste klik" disabled={step === steps} onClick={() => setStep(step + 1)} />
        </div>
      )}
    </>
  )
}
