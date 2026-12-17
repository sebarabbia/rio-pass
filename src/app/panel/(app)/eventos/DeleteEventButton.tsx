'use client'

import { useFormStatus } from 'react-dom'
import { deleteEvent } from './actions'

export function DeleteEventButton({ id, name }: { id: string; name: string }) {
  return (
    <form
      action={deleteEvent}
      onSubmit={(e) => {
        if (!confirm(`¿Eliminar «${name}»? Esta acción no se puede deshacer.`)) e.preventDefault()
      }}
    >
      <input type="hidden" name="id" value={id} />
      <DeleteSubmit />
    </form>
  )
}

function DeleteSubmit() {
  const { pending } = useFormStatus()
  return (
    <button type="submit" className="pn-btn is-danger is-sm" disabled={pending} aria-busy={pending}>
      {pending ? 'Eliminando…' : 'Eliminar fecha'}
    </button>
  )
}
