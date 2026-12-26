'use client'

import { useTransition } from 'react'
import { toast } from '@/components/Toast'
import { letIn } from './actions'

const COUNTS = [10, 50, 100]

/** Hace entrar gente inventada, para ver moverse los números. */
export function LetIn({ eventId }: { eventId: string }) {
  const [pending, start] = useTransition()
  const run = (count: number) =>
    start(async () => {
      const n = await letIn(eventId, count).catch(() => null)
      if (n === null) toast('No se pudo. Probá de nuevo.', 'error')
      else toast(n === 0 ? 'Ya entraron todos' : n === 1 ? 'Entró 1' : `Entraron ${n}`)
    })
  return (
    <div className="pn-actions" role="group" aria-label="Que entren">
      {COUNTS.map((n) => (
        <button key={n} type="button" className="pn-btn is-secondary" onClick={() => run(n)} disabled={pending} aria-label={`Que entren ${n}`}>
          {n}
        </button>
      ))}
    </div>
  )
}
