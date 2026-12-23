import { Link } from '@/components/Link'
import { useRouter } from 'next/navigation'
import { useEffect, useId } from 'react'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { RewardModal, RewardModalTitle } from '@/components/RewardModal'
import { formatPoints, unavailableText, type CatalogReward } from '@/lib/rewards-shared'

/** Por qué no se puede canjear ahora, tenga los puntos que tenga. */
function blockedReason(reward: CatalogReward, signedIn: boolean, entryEvents: EntryOption[]) {
  if (!reward.available) return unavailableText(reward)
  if (reward.kind === 'entrada' && signedIn && !entryEvents.some((e) => !e.taken)) {
    return entryEvents.length > 0
      ? 'Ya tenés un QR para las fechas con cupo.'
      : unavailableText({ ...reward, unavailable_reason: 'sin_fechas' })
  }
  return null
}

export function canRedeem(reward: CatalogReward, balance: number | null, entryEvents: EntryOption[]) {
  return balance !== null && balance >= reward.points && blockedReason(reward, true, entryEvents) === null
}

/** Lo que se ve al tocar Canjear cuando todavía no se puede. */
export function RewardBlocked({
  reward,
  balance,
  entryEvents,
  onContinue,
  onClose,
}: {
  reward: CatalogReward
  balance: number | null
  entryEvents: EntryOption[]
  onContinue: () => void
  onClose: () => void
}) {
  const titleId = useId()
  const router = useRouter()
  // La página puede llevar un rato abierta: se vuelve a consultar, por si justo empezó el horario.
  useEffect(() => router.refresh(), [router])

  const reason = blockedReason(reward, balance !== null, entryEvents)
  const missing = balance === null ? 0 : Math.max(0, reward.points - balance)
  return (
    <RewardModal titleId={titleId} onClose={onClose}>
      <RewardModalTitle id={titleId}>{reward.name}</RewardModalTitle>
      {reason && <p className="rw-dialog-text" role="status">{reason}</p>}
      {missing > 0 && (
        <p className="rw-dialog-text">
          Cuesta {formatPoints(reward.points)}: {missing === 1 ? 'te falta' : 'te faltan'} {formatPoints(missing)}.
        </p>
      )}
      {balance === null ? (
        <>
          <p className="rw-dialog-text">Para canjear, ingresá a tu cuenta.</p>
          <Link href="/ingresar?next=%2Frewards" className="btn btn-primary btn-block">Ingresar</Link>
        </>
      ) : !reason && missing === 0 ? (
        <>
          <p className="rw-dialog-text" role="status">Ya lo podés canjear.</p>
          <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>Canjear ahora</button>
        </>
      ) : (
        <button type="button" className="btn btn-secondary btn-block" onClick={onClose}>Entendido</button>
      )}
    </RewardModal>
  )
}
