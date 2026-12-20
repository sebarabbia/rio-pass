'use client'

import { useRouter } from 'next/navigation'
import { useId, useRef, useState, useTransition } from 'react'
import { claimRewardEntry } from '@/app/(sitio)/rewards/actions'
import { defaultEntry, RewardEntryPicker, type EntryOption } from '@/components/RewardEntryPicker'
import { RewardModal, RewardModalTitle } from '@/components/RewardModal'
import { rewardErrorMessage } from '@/lib/rewards-shared'

export const NETWORK_ERROR = 'Se cortó la conexión. Antes de probar de nuevo, fijate en Mi cuenta si ya quedó hecho.'

/** Elegir la fecha de una entrada libre que salió en la caja y abrir su QR. */
export function RewardClaimForm({
  redemptionId,
  entryEvents,
  onBusy,
}: {
  redemptionId: string
  entryEvents: EntryOption[]
  onBusy: (busy: boolean) => void
}) {
  const router = useRouter()
  const [eventId, setEventId] = useState(() => defaultEntry(entryEvents))
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [leaving, setLeaving] = useState(false)
  const sending = useRef(false)
  const busy = pending || leaving
  const chosen = entryEvents.find((e) => e.event_id === eventId && !e.taken)

  function claim() {
    if (sending.current) return
    if (!chosen) {
      setError(rewardErrorMessage('elegi_fecha'))
      return
    }
    sending.current = true
    setError(null)
    onBusy(true)
    startTransition(async () => {
      const response = await claimRewardEntry(redemptionId, chosen.event_id).catch(() => ({ ok: false as const, error: NETWORK_ERROR }))
      if (response.ok) {
        setLeaving(true)
        router.push(`/qr/${response.ticketCode}`)
        return
      }
      sending.current = false
      onBusy(false)
      setError(response.error)
    })
  }

  return (
    <>
      <RewardEntryPicker events={entryEvents} value={eventId} onChange={setEventId} disabled={busy} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary btn-block" onClick={claim} disabled={busy} aria-busy={busy}>
        {leaving ? 'Abriendo tu QR…' : pending ? 'Guardando…' : 'Confirmar la fecha'}
      </button>
    </>
  )
}

/** Botón "Elegir fecha" de Mis canjes, con su ventana. */
export function RewardClaim({ redemptionId, entryEvents }: { redemptionId: string; entryEvents: EntryOption[] }) {
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  function close() {
    setOpen(false)
    setBusy(false)
  }

  if (!entryEvents.some((e) => !e.taken)) {
    return <p className="muted small">Ahora no hay fechas con cupo para vos. Cuando haya, la elegís acá.</p>
  }
  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        Elegir fecha
      </button>
      {open && (
        <RewardModal titleId={titleId} busy={busy} onClose={close}>
          <RewardModalTitle id={titleId}>Tu entrada libre</RewardModalTitle>
          <p className="rw-dialog-text">El QR de ingreso queda a tu nombre y no se puede pasar a otra persona.</p>
          <RewardClaimForm redemptionId={redemptionId} entryEvents={entryEvents} onBusy={setBusy} />
        </RewardModal>
      )}
    </>
  )
}
