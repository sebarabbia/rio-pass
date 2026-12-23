'use client'

import { useState } from 'react'
import { canRedeem, RewardBlocked } from '@/components/RewardBlocked'
import { RewardCard } from '@/components/RewardCard'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { RewardRedeem, type RedeemTarget } from '@/components/RewardRedeem'
import type { CatalogReward } from '@/lib/rewards-shared'

/**
 * Catálogo de premios. `balance` es null sin sesión. La ventana del canje vive acá y no en
 * cada tarjeta: al canjear, el catálogo se actualiza (bajan los puntos, se agota el premio)
 * y lo que tocó en la caja tiene que seguir en pantalla.
 */
export function RewardCatalog({
  rewards,
  balance,
  entryEvents,
}: {
  rewards: CatalogReward[]
  balance: number | null
  entryEvents: EntryOption[]
}) {
  const [target, setTarget] = useState<RedeemTarget | null>(null)
  const [blockedId, setBlockedId] = useState<string | null>(null)
  // Del catálogo en pantalla y no una copia: si se actualiza, el motivo también.
  const blocked = rewards.find((r) => r.id === blockedId)

  // La caja sorpresa va primera y a lo ancho: es la que da ganas de abrir.
  const box = rewards.find((r) => r.caja_options && r.caja_options.length > 0)
  const ordered = box ? [box, ...rewards.filter((r) => r !== box)] : rewards

  function open(reward: CatalogReward) {
    setBlockedId(null)
    setTarget({ reward, balance: balance ?? 0, entryEvents })
  }

  if (rewards.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">Pronto cargamos los premios</p>
        <p>Mientras tanto, tus puntos se siguen sumando.</p>
      </div>
    )
  }
  return (
    <>
      <ul className={`rw-catalog${box ? ' has-feature' : ''}`}>
        {ordered.map((reward) => (
          <RewardCard
            key={reward.id}
            reward={reward}
            balance={balance}
            onRedeem={() => (canRedeem(reward, balance, entryEvents) ? open(reward) : setBlockedId(reward.id))}
          />
        ))}
      </ul>
      {blocked && (
        <RewardBlocked
          reward={blocked}
          balance={balance}
          entryEvents={entryEvents}
          onContinue={() => open(blocked)}
          onClose={() => setBlockedId(null)}
        />
      )}
      {target && <RewardRedeem key={target.reward.id} target={target} catalog={rewards} onClose={() => setTarget(null)} />}
    </>
  )
}

/** Ocupa un alto parecido al del catálogo, para que las anclas de más abajo no salten al cargar. */
export function RewardCatalogSkeleton() {
  return (
    <>
      <p className="rw-sr" role="status">Cargando los premios…</p>
      <ul className="rw-catalog has-feature" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <li key={i} className="rw-card is-skeleton">
            <span className="rw-photo is-empty" />
          </li>
        ))}
      </ul>
    </>
  )
}
