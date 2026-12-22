import { RewardPhoto } from '@/components/RewardPhoto'
import { formatPoints, type CatalogReward } from '@/lib/rewards-shared'

const orList = new Intl.ListFormat('es', { type: 'disjunction' })

/**
 * Un premio del catálogo. Se ve siempre normal y con el botón activo: si ahora no se puede
 * canjear (horario, fechas, puntos), el motivo aparece recién al tocarlo (RewardBlocked).
 * Solo lo agotado queda en gris. `balance` es null sin sesión.
 */
export function RewardCard({ reward, balance, onRedeem }: { reward: CatalogReward; balance: number | null; onRedeem: () => void }) {
  const soldOut = reward.unavailable_reason === 'sin_stock'
  return (
    <li className={`rw-card${soldOut ? ' is-locked' : ''}`}>
      <RewardPhoto path={reward.photo_path} />
      <div className="rw-card-body">
        <h3 className="rw-card-name">{reward.name}</h3>
        <p className="rw-card-points">{formatPoints(reward.points)}</p>
        {reward.description && <p className="rw-card-text">{reward.description}</p>}
        {reward.caja_options && reward.caja_options.length > 0 && (
          <p className="rw-card-text">Te puede tocar: {orList.format(reward.caja_options)}.</p>
        )}
      </div>
      <div className="rw-card-foot">
        {!soldOut && balance !== null && balance < reward.points && <Missing points={reward.points} balance={balance} />}
        <button type="button" className={`btn ${soldOut ? 'btn-secondary' : 'btn-primary'} btn-block`} onClick={onRedeem} disabled={soldOut}>
          {soldOut ? 'Agotado' : 'Canjear'}
          <span className="rw-sr"> {reward.name}</span>
        </button>
      </div>
    </li>
  )
}

function Missing({ points, balance }: { points: number; balance: number }) {
  const missing = points - balance
  const pct = Math.max(0, Math.min(100, Math.floor((balance / points) * 100)))
  return (
    <>
      <p className="rw-card-missing">
        {missing === 1 ? 'Te falta' : 'Te faltan'} {formatPoints(missing)}
      </p>
      <span className="rw-progress" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
    </>
  )
}
