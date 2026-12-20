'use client'

import { useState } from 'react'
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
      <ul className="rw-catalog">
        {rewards.map((reward) => (
          <RewardCard
            key={reward.id}
            reward={reward}
            balance={balance}
            entryEvents={entryEvents}
            onRedeem={() => setTarget({ reward, balance: balance ?? 0, entryEvents })}
          />
        ))}
      </ul>
      {target && <RewardRedeem key={target.reward.id} target={target} catalog={rewards} onClose={() => setTarget(null)} />}
    </>
  )
}

/** Ocupa un alto parecido al del catálogo, para que las anclas de más abajo no salten al cargar. */
export function RewardCatalogSkeleton() {
  return (
    <>
      <p className="rw-sr" role="status">Cargando los premios…</p>
      <ul className="rw-catalog" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <li key={i} className="rw-card is-skeleton">
            <span className="rw-photo is-empty" />
          </li>
        ))}
      </ul>
    </>
  )
}
