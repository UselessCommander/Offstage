import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { useCallback, useEffect, useState } from 'react'
import { type Analysis, analyze, type Cell, type Dataset, type Question, refresh } from './survey'

type Sheet = { name: string; rows: Cell[][] }
type Book = { title: string; path: string; modified: number; sheets: Sheet[] }
export type Stored = { set: Dataset; changed: boolean; missing: boolean }
/** Flere ark med tal: så skal man vælge. */
export type SheetChoice = { book: Book; names: string[]; into: Dataset | null }

const useful = (a: Analysis) => a.questions.length > 0

/** Databiblioteket. Det ligger på computeren og er det samme i alle præsentationer. */
export function useData(onMessage: (message: string) => void) {
  const [sets, setSets] = useState<Stored[]>([])
  const [current, setCurrent] = useState('')
  const [choice, setChoice] = useState<SheetChoice | null>(null)

  const load = useCallback(async () => setSets(await invoke<Stored[]>('data_list')), [])
  useEffect(() => {
    void load().catch((e) => onMessage(String(e)))
    // Filen kan være gemt i Excel, mens Offstage var i baggrunden.
    const again = () => void load().catch(() => {})
    addEventListener('focus', again)
    return () => removeEventListener('focus', again)
  }, [load, onMessage])

  const store = useCallback(async (set: Dataset) => {
    await invoke('data_save', { set })
    await load()
    setCurrent(set.id)
  }, [load])

  /** Tager ét ark ind. Med `into` bliver et gammelt datasæt opdateret. Giver datasættet, når tallene er nye. */
  const take = useCallback(async (book: Book, name: string, into: Dataset | null): Promise<Dataset | null> => {
    setChoice(null)
    const found = analyze(book.sheets.find((s) => s.name === name)?.rows ?? [])
    if (!useful(found)) throw 'Offstage fandt ingen spørgsmål, der kan vises som diagram. Første række skal være overskrifter, og der skal være mindst ét svar under.'
    const next = into ? refresh(into, found) : { questions: found.questions, missing: [] }
    const set: Dataset = {
      id: into?.id ?? await invoke<string>('create_id'),
      title: into?.title ?? (book.sheets.filter((s) => s.rows.length > 1).length > 1 && name ? `${book.title} – ${name}` : book.title),
      path: book.path, sheet: name, modified: book.modified, read: Date.now(),
      answers: found.answers, questions: next.questions, skipped: found.skipped,
    }
    await store(set)
    if (next.missing.length) onMessage(`Findes ikke længere i filen: ${next.missing.join(', ')}. Diagrammer på dine slides er ikke ændret.`)
    return into && set
  }, [store, onMessage])

  const importFile = useCallback(async () => {
    const chosen = await open({ filters: [{ name: 'Excel og CSV', extensions: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv'] }] })
    if (!chosen) return null
    const book = await invoke<Book>('data_read', { path: chosen })
    // Er filen læst før, er det nye svar og ikke et nyt spørgeskema.
    const names = book.sheets.filter((s) => useful(analyze(s.rows))).map((s) => s.name)
    if (names.length > 1) {
      setChoice({ book, names, into: null })
      return null
    }
    const name = names[0] ?? book.sheets[0]?.name ?? ''
    const known = sets.find((s) => s.set.path === chosen && s.set.sheet === name)
    return take(book, name, known?.set ?? null)
  }, [sets, take])

  /** Henter de nyeste svar. Er filen flyttet, eller er der eksporteret en ny, vælger man den. */
  const update = useCallback(async (set: Dataset, pick: boolean) => {
    const path = pick ? await open({ filters: [{ name: 'Excel og CSV', extensions: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv'] }] }) : set.path
    if (!path) return null
    const book = await invoke<Book>('data_read', { path })
    const name = book.sheets.some((s) => s.name === set.sheet) ? set.sheet : book.sheets.find((s) => useful(analyze(s.rows)))?.name ?? ''
    const next = refresh(set, analyze(book.sheets.find((s) => s.name === name)?.rows ?? []))
    // Vælges en helt anden fil ved en fejl, skal det gamle ikke forsvinde.
    if (set.questions.length && next.missing.length === set.questions.length) throw 'Filen har ingen af de samme spørgsmål. Importér den som et nyt datasæt i stedet.'
    return take(book, name, set)
  }, [take])

  const change = useCallback((set: Dataset, key: string, edit: (q: Question) => Question) => {
    const within = (list: Question[]): Question[] => list.map((q) => (q.key === key ? edit(q) : q.parts ? { ...q, parts: within(q.parts) } : q))
    return store({ ...set, questions: within(set.questions) })
  }, [store])

  const remove = useCallback(async (id: string) => {
    await invoke('data_delete', { id })
    await load()
  }, [load])

  const shown = sets.find((s) => s.set.id === current) ?? sets[0]
  return { sets, shown, select: setCurrent, choice, setChoice, take, importFile, update, change, store, remove }
}
export type DataStore = ReturnType<typeof useData>
