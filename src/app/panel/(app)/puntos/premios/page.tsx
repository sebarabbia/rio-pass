import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { boxOdds } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/server'
import { PuntosHeader } from '../PuntosNav'
import { BoxSummary, formatChance } from './BoxSummary'
import { REWARD_COLUMNS, type Reward } from './fields'
import { NewReward } from './NewReward'
import { RewardCard } from './RewardCard'

export const metadata: Metadata = { title: 'Premios' }

export default function RewardsPage() {
  return (
    <Suspense fallback={<PanelLoading label="Cargando los premios…" />}>
      <Rewards />
    </Suspense>
  )
}

async function Rewards() {
  await requireStaff('/panel/puntos/premios')

  // Sin caché: el panel siempre ve lo último que se cargó (RLS le muestra también los pausados).
  const supabase = await createClient()
  const { data, error } = await supabase.from('rewards').select(REWARD_COLUMNS).order('sort_order').order('points').order('name')

  return (
    <>
      <PuntosHeader current="premios">Lo que la gente puede canjear con sus puntos. Los premios activos se ven en la web.</PuntosHeader>
      {error ? (
        <p className="pn-error" role="alert">
          No se pudieron cargar los premios: {error.message}
        </p>
      ) : (
        <RewardsView rewards={data} />
      )}
    </>
  )
}

function RewardsView({ rewards }: { rewards: Reward[] }) {
  const { odds, expected } = boxOdds(rewards)
  const chances = new Map(odds.map((o) => [o.reward.id, formatChance(o.chance)]))
  const boxes = rewards.filter((r) => r.kind === 'caja')
  const losing = boxes.filter((r) => r.is_active && expected > r.points)
  const nextOrder = Math.min(rewards.reduce((max, r) => Math.max(max, r.sort_order), 0) + 10, 9999)

  return (
    <>
      {losing.length > 0 && (
        <p className="pn-notice" role="status">
          <strong>La caja sorpresa le sale cara a Rio.</strong> En promedio entrega premios que valen más puntos de los que cuesta{' '}
          {losing.map((r) => `“${r.name}”`).join(', ')}. Subile el precio o hacé que los premios caros salgan menos seguido.{' '}
          <a href="#caja">Ver las probabilidades</a>
        </p>
      )}

      <NewReward nextOrder={nextOrder} />

      <section className="pn-stack" aria-labelledby="h-catalogo">
        <h2 id="h-catalogo" className="pn-panel-title">
          Catálogo <span className="gn-title-count">{rewards.length}</span>
        </h2>
        {rewards.length === 0 ? (
          <div className="pn-panel">
            <p className="pn-muted">Todavía no hay premios. Con “Crear premio” cargás el primero: nombre, foto y cuántos puntos vale.</p>
          </div>
        ) : (
          <ul className="gn-rewards">
            {rewards.map((reward) => (
              <RewardCard key={reward.id} reward={reward} boxChance={chances.get(reward.id) ?? null} />
            ))}
          </ul>
        )}
      </section>

      <BoxSummary boxes={boxes} odds={odds} expected={expected} />
    </>
  )
}
