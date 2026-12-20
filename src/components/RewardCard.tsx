import Link from 'next/link'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { RewardPhoto } from '@/components/RewardPhoto'
import { formatPoints, formatWindow, unavailableText, type CatalogReward } from '@/lib/rewards-shared'

const orList = new Intl.ListFormat('es', { type: 'disjunction' })

/** Un premio del catálogo. `balance` es null sin sesión. */
export function RewardCard({
  reward,
  balance,
  entryEvents,
  onRedeem,
}: {
  reward: CatalogReward
  balance: number | null
  entryEvents: EntryOption[]
  onRedeem: () => void
}) {
  const locked = lockedReason(reward, balance !== null, entryEvents)
  const window = formatWindow(reward.window_start, reward.window_end)
  // Si está bloqueado por el horario, el motivo ya lo dice.
  const showWindow = reward.kind === 'retiro' && window && reward.unavailable_reason !== 'fuera_de_horario'
  return (
    <li className={`rw-card${locked ? ' is-locked' : ''}`}>
      <RewardPhoto path={reward.photo_path} />
      <div className="rw-card-body">
        <h3 className="rw-card-name">{reward.name}</h3>
        <p className="rw-card-points">{formatPoints(reward.points)}</p>
        {reward.description && <p className="rw-card-text">{reward.description}</p>}
        {reward.caja_options && reward.caja_options.length > 0 && (
          <p className="rw-card-text">Te puede tocar: {orList.format(reward.caja_options)}.</p>
        )}
        {showWindow && <p className="rw-card-when">Se canjea de {window}, la noche del evento</p>}
      </div>
      <div className="rw-card-foot">
        <Action reward={reward} balance={balance} locked={locked} onRedeem={onRedeem} />
      </div>
    </li>
  )
}

function Action({
  reward,
  balance,
  locked,
  onRedeem,
}: {
  reward: CatalogReward
  balance: number | null
  locked: string | null
  onRedeem: () => void
}) {
  const name = <span className="rw-sr"> {reward.name}</span>
  if (locked) {
    return (
      <>
        <p className="rw-card-reason">{locked}</p>
        <button type="button" className="btn btn-secondary btn-block" disabled>Bloqueado</button>
      </>
    )
  }
  if (balance === null) {
    return (
      <Link href="/ingresar?next=%2Frewards" className="btn btn-secondary btn-block">
        Ingresá para canjear{name}
      </Link>
    )
  }
  const missing = reward.points - balance
  if (missing > 0) {
    const pct = Math.max(0, Math.min(100, Math.floor((balance / reward.points) * 100)))
    return (
      <>
        <p className="rw-card-missing">
          {missing === 1 ? 'Te falta' : 'Te faltan'} {formatPoints(missing)}
        </p>
        <span className="rw-progress" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
        <button type="button" className="btn btn-secondary btn-block" disabled>Canjear{name}</button>
      </>
    )
  }
  return (
    <button type="button" className="btn btn-primary btn-block" onClick={onRedeem}>
      {reward.kind === 'caja' ? 'Abrir' : 'Canjear'}
      {name}
    </button>
  )
}

/** Por qué no se puede canjear ahora, tenga los puntos que tenga. */
function lockedReason(reward: CatalogReward, signedIn: boolean, entryEvents: EntryOption[]) {
  if (!reward.available) return unavailableText(reward)
  if (reward.kind === 'entrada' && signedIn && !entryEvents.some((e) => !e.taken)) {
    return entryEvents.length > 0
      ? 'Ya tenés un QR para las fechas con cupo'
      : unavailableText({ ...reward, unavailable_reason: 'sin_fechas' })
  }
  return null
}
