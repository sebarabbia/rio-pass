'use client'

import { useId, useRef, useState } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { SubmitButton } from '@/components/SubmitButton'
import { formatPoints, formatWindow, rewardPhotoUrl } from '@/lib/rewards-shared'
import { deleteReward, setRewardActive } from './actions'
import { KIND_LABEL, type Reward } from './fields'
import { RewardForm } from './RewardForm'

/** "Se retira en la puerta, de 2 a 4 h" / "Descuento en la compra: 20%". */
function kindText(reward: Reward) {
  const label = KIND_LABEL[reward.kind]
  if (reward.kind === 'descuento') return `${label}: ${reward.discount_percent}%`
  if (reward.kind !== 'retiro') return label
  const window = formatWindow(reward.window_start, reward.window_end)
  return window ? `${label}, de ${window}` : `${label}, toda la noche`
}

function stockText(stock: number | null) {
  if (stock === null) return 'Sin límite de stock'
  if (stock === 0) return 'Sin stock'
  return stock === 1 ? 'Queda 1' : `Quedan ${stock.toLocaleString('es-AR')}`
}

type Props = {
  reward: Reward
  /** Probabilidad de que salga en la caja, ya escrita ("20%"); null si hoy no sale. */
  boxChance: string | null
}

/** Un premio del catálogo: lo que ve el cliente más sus controles (editar, pausar, eliminar). */
export function RewardCard({ reward, boxChance }: Props) {
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const editId = useId()
  const photo = rewardPhotoUrl(reward.photo_path)

  return (
    <li className={`pn-panel gn-reward${editing ? ' is-editing' : ''}${reward.is_active ? '' : ' is-paused'}`}>
      <div className="gn-reward-info">
        <div className="gn-reward-photo">
          {/* eslint-disable-next-line @next/next/no-img-element -- foto ya optimizada al subirla */}
          {photo ? <img src={photo} alt="" width={96} height={96} loading="lazy" /> : <span>Sin foto</span>}
        </div>
        <div className="gn-reward-body">
          <h3 className="gn-reward-name">{reward.name}</h3>
          <p className="gn-reward-points">{formatPoints(reward.points)}</p>
          {(!reward.is_active || reward.stock === 0) && (
            <p className="gn-chips">
              {!reward.is_active && <span className="pn-chip is-warn">Pausado</span>}
              {reward.stock === 0 && <span className="pn-chip is-bad">Agotado</span>}
            </p>
          )}
          <ul className="gn-reward-facts">
            <li>{kindText(reward)}</li>
            <li>{stockText(reward.stock)}</li>
            {boxChance && <li>Sale en la caja sorpresa: {boxChance}</li>}
          </ul>
        </div>
      </div>
      {reward.description && <p className="gn-reward-desc">{reward.description}</p>}

      <div className="pn-actions gn-reward-actions">
        <button
          ref={editButton}
          type="button"
          className="pn-btn is-secondary is-sm"
          aria-expanded={editing}
          aria-controls={editId}
          aria-label={`Editar ${reward.name}`}
          onClick={() => setEditing(!editing)}
        >
          Editar
        </button>
        <ActionForm
          action={setRewardActive}
          success={reward.is_active ? 'Premio pausado' : 'Premio activado'}
          error="No se pudo cambiar el premio."
        >
          <input type="hidden" name="id" value={reward.id} />
          <input type="hidden" name="active" value={reward.is_active ? 'no' : 'si'} />
          <SubmitButton className="pn-btn is-secondary is-sm">{reward.is_active ? 'Pausar' : 'Activar'}</SubmitButton>
        </ActionForm>
        <ActionForm action={deleteReward} success="Premio eliminado" error="No se pudo eliminar el premio.">
          <input type="hidden" name="id" value={reward.id} />
          <ConfirmSubmit
            message={`¿Eliminar “${reward.name}”? Deja de verse en la web. Los canjes ya hechos no se pierden: cada uno guarda su copia del premio y los que están sin usar siguen valiendo. Si es por un tiempo, te conviene pausarlo.`}
            className="pn-btn is-danger is-sm"
          >
            Eliminar
          </ConfirmSubmit>
        </ActionForm>
      </div>

      <div id={editId} className="gn-reward-edit" hidden={!editing}>
        {editing && (
          <RewardForm
            reward={reward}
            onDone={() => {
              setEditing(false)
              editButton.current?.focus()
            }}
          />
        )}
      </div>
    </li>
  )
}
