'use client'

import { useId, useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { deletePrize } from './actions'
import { PrizeForm } from './PrizeForm'

type Prize = { id: string; position_from: number; position_to: number; title: string; description: string }

/** Un premio de la lista, con su edición desplegable y el botón para eliminarlo. */
export function PrizeItem({ prize, positions }: { prize: Prize; positions: string }) {
  const [editing, setEditing] = useState(false)
  const editId = useId()

  return (
    <li className="gn-prize">
      <p className="gn-prize-pos">{positions}</p>
      <div className="gn-prize-body">
        <p className="gn-prize-title">{prize.title}</p>
        {prize.description && <p className="gn-prize-desc">{prize.description}</p>}
      </div>
      <div className="gn-prize-actions">
        <button
          type="button"
          className="pn-btn is-secondary is-sm"
          aria-expanded={editing}
          aria-controls={editId}
          onClick={() => setEditing((open) => !open)}
        >
          Editar
        </button>
        <ActionForm action={deletePrize} success="Premio eliminado" error="No se pudo eliminar el premio.">
          <input type="hidden" name="id" value={prize.id} />
          <ConfirmSubmit message={`¿Eliminar el premio “${prize.title}”? Deja de verse en el ranking de la web.`} className="pn-btn is-danger is-sm">
            Eliminar
          </ConfirmSubmit>
        </ActionForm>
      </div>
      <div id={editId} className="gn-prize-edit" hidden={!editing}>
        {editing && <PrizeForm prize={prize} onDone={() => setEditing(false)} />}
      </div>
    </li>
  )
}
