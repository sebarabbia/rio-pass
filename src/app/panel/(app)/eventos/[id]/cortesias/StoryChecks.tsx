'use client'

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { RewardModal } from '@/components/RewardModal'
import { toast } from '@/components/Toast'
import { createClient } from '@/lib/supabase/client'

type Story = 1 | 2
const STORIES: Story[] = [1, 2]
const LABEL = { 1: 'Primera historia', 2: 'Segunda historia' } as const

const SYNC_MS = 15_000
const TIMEOUT_MS = 12_000

const keyOf = (rrppId: string, story: Story) => `${rrppId}:${story}`

/** El cambio que espera confirmación. */
type Ask = { rrppId: string; name: string; story: Story; done: boolean }

type Board = { marks: ReadonlySet<string>; ids: string[]; ask: (change: Ask) => void }
const BoardContext = createContext<Board | null>(null)

function useBoard() {
  const board = useContext(BoardContext)
  if (!board) throw new Error('Falta <StoryBoard>.')
  return board
}

/** Lo guardado de una casilla y lo que se quiere: difieren mientras se guarda. */
type Cell = { saved: boolean; want: boolean; saving: boolean; at: number }

type Props = {
  eventId: string
  /** Los RRPP que se ven, para el contador. */
  ids: string[]
  /** Historias ya marcadas ("<rrpp>:<1|2>"). */
  initial: string[]
  children: React.ReactNode
}

/**
 * Control de historias de la fecha. Cada toque pide confirmación, para que un descuido no ponga ni saque
 * una historia; al confirmar se ve al instante y se guarda sin recargar la tabla. Como lo usan varios organizadores a la vez, trae cada tanto lo
 * que marcaron los demás.
 */
export function StoryBoard({ eventId, ids, initial, children }: Props) {
  const [asking, setAsking] = useState<Ask | null>(null)
  const titleId = useId()
  const [marks, setMarks] = useState<ReadonlySet<string>>(() => new Set(initial))
  const supabase = useMemo(() => createClient(), [])
  const cells = useRef(new Map<string, Cell>())
  const clock = useRef(0)
  const shown = useRef(marks)

  const show = useCallback((next: ReadonlySet<string>) => {
    shown.current = next
    setMarks(next)
  }, [])

  const paint = useCallback(
    (key: string, on: boolean) => {
      const next = new Set(shown.current)
      if (on) next.add(key)
      else next.delete(key)
      show(next)
    },
    [show],
  )

  const save = useCallback(
    async ({ rrppId, story, done: want }: Ask) => {
      const key = keyOf(rrppId, story)
      const now = shown.current.has(key)
      const cell = cells.current.get(key) ?? { saved: now, want: now, saving: false, at: 0 }
      cells.current.set(key, cell)
      if (!cell.saving) cell.saved = now
      cell.want = want
      cell.at = ++clock.current
      paint(key, cell.want)
      // Un pedido a la vez por casilla: con cambios seguidos vale el último.
      if (cell.saving) return
      cell.saving = true
      while (cell.saved !== cell.want) {
        const done = cell.want
        const { error } = await supabase
          .rpc('set_story_check', { _event_id: eventId, _rrpp_id: rrppId, _story: story, _done: done })
          .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
        if (error) {
          cell.want = cell.saved
          paint(key, cell.saved)
          toast('No se guardó. Revisá la conexión y probá de nuevo.', 'error')
          break
        }
        cell.saved = done
      }
      cell.saving = false
      cell.at = ++clock.current
    },
    [eventId, paint, supabase],
  )

  useEffect(() => {
    let alive = true
    async function sync() {
      if (document.visibilityState !== 'visible') return
      const at = clock.current
      // Una por historia: la base devuelve hasta 1000 filas por pedido.
      const answers = await Promise.all(
        STORIES.map((story) => supabase.from('rrpp_story_checks').select('rrpp_id').eq('event_id', eventId).eq('story', story)),
      )
      if (!alive || answers.some((a) => a.error)) return
      const next = new Set(answers.flatMap((a, i) => (a.data ?? []).map((r) => keyOf(r.rrpp_id, STORIES[i]))))
      // Lo que se tocó mientras tanto vale más que esta respuesta.
      for (const [key, cell] of cells.current) {
        if (!cell.saving && cell.at <= at) continue
        if (cell.want) next.add(key)
        else next.delete(key)
      }
      const before = shown.current
      if (next.size !== before.size || [...next].some((k) => !before.has(k))) show(next)
    }
    void sync()
    const timer = setInterval(sync, SYNC_MS)
    document.addEventListener('visibilitychange', sync)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [eventId, show, supabase])

  const board = useMemo(() => ({ marks, ids, ask: setAsking }), [marks, ids])
  return (
    <BoardContext value={board}>
      {children}
      {asking && (
        <RewardModal titleId={titleId} className="pn-dialog" onClose={() => setAsking(null)}>
          <div className="fe-deliver">
            <h2 id={titleId} className="pn-dialog-title" tabIndex={-1} autoFocus>
              {asking.done ? '¿Marcar' : '¿Sacar'} la {LABEL[asking.story].toLowerCase()} de {asking.name}?
            </h2>
            <button
              type="button"
              className={`pn-btn is-block${asking.done ? '' : ' is-danger'}`}
              onClick={() => {
                void save(asking)
                setAsking(null)
              }}
            >
              {asking.done ? 'Sí, la subió' : 'Sí, sacarla'}
            </button>
          </div>
        </RewardModal>
      )}
    </BoardContext>
  )
}

/** Encabezado de la columna: cuántos de los que se ven subieron cada historia. */
export function StoryCounts() {
  const { marks, ids } = useBoard()
  return (
    <span className="fe-story-pair">
      {STORIES.map((story) => {
        const done = ids.filter((id) => marks.has(keyOf(id, story))).length
        return (
          <span key={story} className="fe-story-count" title={`${LABEL[story]}: ${done} de ${ids.length}`}>
            {done}/{ids.length}
          </span>
        )
      })}
    </span>
  )
}

/** Los dos botoncitos de un RRPP. */
export function StoryChecks({ rrppId, name }: { rrppId: string; name: string }) {
  const { marks, ask } = useBoard()
  return (
    <span className="fe-story-pair">
      {STORIES.map((story) => {
        const done = marks.has(keyOf(rrppId, story))
        const label = `${LABEL[story]} de ${name}: ${done ? 'subida' : 'sin subir'}`
        return (
          <button key={story} type="button" className="fe-story" aria-pressed={done} aria-label={label} title={label} onClick={() => ask({ rrppId, name, story, done: !done })}>
            <span>{story}</span>
          </button>
        )
      })}
    </span>
  )
}
