import { invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { useCallback, useEffect, useState } from 'react'
import type { Code } from '../deck'
import { approve } from './trust'

export type Snippet = { id: string; name: string; kind: 'element' | 'effect'; code: Code; width: number; height: number; at: number }
export type NewSnippet = Pick<Snippet, 'name' | 'kind' | 'code' | 'width' | 'height'>
const FILTERS = [{ name: 'Snippets fra Offstage', extensions: ['snippets'] }]

/** Biblioteket på computeren. Det er det samme, uanset hvilken præsentation der er åben. */
export function useSnippets(onError: (message: string) => void) {
  const [list, setList] = useState<Snippet[]>([])
  /** Læst fra en fil, men ikke gemt endnu. */
  const [incoming, setIncoming] = useState<Snippet[] | null>(null)
  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    try { await work() } catch (e) { onError(String(e)) }
  }, [onError])
  useEffect(() => { void attempt(async () => setList(await invoke<Snippet[]>('snippet_list'))) }, [attempt])

  const keep = (snippets: NewSnippet[]) => attempt(async () => setList(await invoke<Snippet[]>('snippet_save', { snippets })))
  const remove = (id: string) => attempt(async () => setList(await invoke<Snippet[]>('snippet_delete', { id })))
  const exportFile = (snippets: NewSnippet[]) => attempt(async () => {
    const name = snippets.length === 1 ? snippets[0].name.replace(/[\\/:*?"<>|]/g, '-') : 'Mine snippets'
    const path = await save({ defaultPath: `${name}.snippets`, filters: FILTERS })
    if (path) await invoke('snippet_export', { path, snippets })
  })
  const importFile = () => attempt(async () => {
    const path = await open({ filters: FILTERS })
    if (path) setIncoming(await invoke<Snippet[]>('snippet_read', { path }))
  })
  const accept = () => {
    if (!incoming) return
    approve(incoming.map((s) => s.code))
    void keep(incoming)
    setIncoming(null)
  }
  return { list, keep, remove, exportFile, importFile, incoming, accept, refuse: () => setIncoming(null) }
}
export type Snippets = ReturnType<typeof useSnippets>
