import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { useDeck } from '../useDeck'
import { makeTools } from './tools'

type Call = { id: number; tool: string; arguments: Record<string, unknown> | null }

const remembered = () => {
  try {
    return localStorage.getItem('ai') === 'on'
  } catch {
    return false
  }
}

export function useAi(store: ReturnType<typeof useDeck>, selected: () => string | undefined) {
  const [on, setOn] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  /** Slides, en AI lige har ændret. */
  const [slides, setSlides] = useState<string[]>([])
  const [used, setUsed] = useState(false)

  const latest = useRef({ store, selected })
  latest.current = { store, selected }
  const calm = useRef(0)

  const toggle = useCallback(async (next: boolean) => {
    setError('')
    try {
      await invoke('ai_enable', { on: next })
      setOn(next)
      localStorage.setItem('ai', next ? 'on' : 'off')
    } catch (e) {
      setError(String(e))
    }
  }, [])

  useEffect(() => {
    if (remembered()) void toggle(true)
  }, [toggle])

  useEffect(() => {
    const tools = makeTools(() => latest.current.store, () => latest.current.selected(), setSlides)
    // Ét kald ad gangen, så to ændringer aldrig bygger på den samme gamle udgave.
    let queue: Promise<unknown> = Promise.resolve()
    const run = async ({ id, tool, arguments: args }: Call) => {
      clearTimeout(calm.current)
      setWorking(true)
      setUsed(true)
      try {
        const work = Object.hasOwn(tools, tool) ? tools[tool] : undefined
        if (!work) throw `Unknown tool: ${tool}`
        await invoke('ai_reply', { id, content: await work(args ?? {}) })
      } catch (e) {
        await invoke('ai_reply', { id, error: e instanceof Error ? e.message : String(e) })
      }
      calm.current = window.setTimeout(() => {
        setWorking(false)
        setSlides([])
      }, 4000)
    }
    const listening = listen<Call>('ai-call', (e) => {
      queue = queue.then(() => run(e.payload)).catch(() => {})
    })
    return () => void listening.then((off) => off())
  }, [])

  return { on, toggle, error, working, slides, used }
}

export type Ai = ReturnType<typeof useAi>
