'use client'

import { Link } from '@/components/Link'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState, useTransition } from 'react'
import { redeemReward } from '@/app/(sitio)/rewards/actions'
import { NETWORK_ERROR } from '@/components/RewardClaim'
import { defaultEntry, RewardEntryPicker, type EntryOption } from '@/components/RewardEntryPicker'
import { RewardModal, RewardModalTitle } from '@/components/RewardModal'
import { RewardReveal } from '@/components/RewardReveal'
import { formatPoints, formatWindow, rewardErrorMessage, type CatalogReward, type RedeemResult } from '@/lib/rewards-shared'

/** Foto del momento en que se abrió la ventana: al canjear, el saldo de la página cambia. */
export type RedeemTarget = { reward: CatalogReward; balance: number; entryEvents: EntryOption[] }

type Failure = { text: string; needsLogin: boolean }

/** Ventana del canje: confirmar (cuánto cuesta y cuánto queda) y, según el premio, qué sigue. */
export function RewardRedeem({ target, catalog, onClose }: { target: RedeemTarget; catalog: CatalogReward[]; onClose: () => void }) {
  const { reward, balance, entryEvents } = target
  const titleId = useId()
  const router = useRouter()
  const [eventId, setEventId] = useState(() => (reward.kind === 'entrada' ? defaultEntry(entryEvents) : null))
  const [failure, setFailure] = useState<Failure | null>(null)
  const [result, setResult] = useState<RedeemResult | null>(null)
  const [pending, startTransition] = useTransition()
  const [leaving, setLeaving] = useState(false)
  const [claiming, setClaiming] = useState(false)
  // El estado tarda un render en deshabilitar el botón: esto frena el doble toque.
  const sending = useRef(false)
  const busy = pending || leaving || claiming

  function redeem() {
    if (sending.current) return
    if (reward.kind === 'entrada' && !eventId) {
      setFailure({ text: rewardErrorMessage('elegi_fecha'), needsLogin: false })
      return
    }
    sending.current = true
    setFailure(null)
    startTransition(async () => {
      const response = await redeemReward(reward.id, eventId).catch(() => ({ ok: false as const, error: NETWORK_ERROR, needsLogin: false }))
      if (!response.ok) {
        sending.current = false
        setFailure({ text: response.error, needsLogin: !!response.needsLogin })
        return
      }
      const done = response.result
      const qr = done.kind === 'retiro' ? `/canje/${done.code}` : done.ticket_code ? `/qr/${done.ticket_code}` : null
      if (qr) {
        setLeaving(true)
        router.push(qr)
        return
      }
      setResult(done)
    })
  }

  return (
    <RewardModal titleId={titleId} busy={busy} onClose={onClose}>
      {result?.prize ? (
        <RewardReveal titleId={titleId} prize={result.prize} catalog={catalog} entryEvents={entryEvents} onBusy={setClaiming} />
      ) : result ? (
        <>
          {/* La key lo monta de nuevo: así recibe el foco y el lector de pantalla anuncia que salió bien. */}
          <RewardModalTitle key="listo" id={titleId}>Ya tenés tu descuento</RewardModalTitle>
          <p className="rw-dialog-text">
            {reward.discount_percent ? `Es un ${reward.discount_percent}% en una entrada. ` : ''}
            Se aplica al comprar en la web, antes de pagar. Hasta que lo uses, queda en Mi cuenta.
          </p>
          <Link href="/#eventos" className="btn btn-primary btn-block">Ver las fechas</Link>
        </>
      ) : (
        <>
          <RewardModalTitle id={titleId}>¿Canjear {reward.name}?</RewardModalTitle>
          <dl className="rw-cost">
            <div>
              <dt>Cuesta</dt>
              <dd>{formatPoints(reward.points)}</dd>
            </div>
            <div>
              <dt>Te quedan</dt>
              <dd>{formatPoints(balance - reward.points)}</dd>
            </div>
          </dl>
          <p className="rw-dialog-text">{whatHappens(reward)}</p>
          {reward.kind === 'entrada' && (
            <RewardEntryPicker events={entryEvents} value={eventId} onChange={setEventId} disabled={busy} />
          )}
          {failure && (
            <p className="form-error" role="alert">
              {failure.text} {failure.needsLogin && <Link href="/ingresar?next=%2Frewards">Ingresar</Link>}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={redeem} disabled={busy} aria-busy={busy}>
            {leaving ? 'Abriendo tu QR…' : pending ? 'Canjeando…' : 'Confirmar el canje'}
          </button>
        </>
      )}
    </RewardModal>
  )
}

/** Qué pasa al confirmar, según el tipo de premio. */
function whatHappens(reward: CatalogReward) {
  const window = formatWindow(reward.window_start, reward.window_end)
  switch (reward.kind) {
    case 'retiro':
      return `Te damos un QR para mostrar en la puerta${window ? `, de ${window}` : ''}.`
    case 'entrada':
      return 'El QR de ingreso queda a tu nombre y no se puede pasar a otra persona.'
    case 'descuento':
      return 'Lo aplicás cuando compres tu entrada en la web.'
    case 'caja':
      return 'La caja se abre en el momento y te toca uno de los premios.'
  }
}
