import { Link } from '@/components/Link'
import { RewardClaimForm } from '@/components/RewardClaim'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { RewardModalTitle } from '@/components/RewardModal'
import { formatWindow, NO_ENTRY_DATES, type CatalogReward, type RedeemResult } from '@/lib/rewards-shared'

/**
 * Lo que tocó en la caja sorpresa. Las dos tapas se abren una sola vez, con CSS; con
 * "reducir movimiento" el premio aparece directamente.
 */
export function RewardReveal({
  titleId,
  prize,
  catalog,
  entryEvents,
  onBusy,
}: {
  titleId: string
  prize: NonNullable<RedeemResult['prize']>
  catalog: CatalogReward[]
  entryEvents: EntryOption[]
  onBusy: (busy: boolean) => void
}) {
  return (
    <>
      <div className="rw-box">
        <RewardModalTitle id={titleId}>
          <span className="rw-box-label">Te tocó</span> {prize.name}
        </RewardModalTitle>
        <span className="rw-box-lid" aria-hidden="true" />
        <span className="rw-box-lid is-right" aria-hidden="true" />
      </div>
      <NextStep prize={prize} catalog={catalog} entryEvents={entryEvents} onBusy={onBusy} />
    </>
  )
}

function NextStep({ prize, catalog, entryEvents, onBusy }: Omit<Parameters<typeof RewardReveal>[0], 'titleId'>) {
  if (prize.kind === 'retiro') {
    // El canje no trae el horario: sale del premio en el catálogo.
    const reward = catalog.find((r) => r.kind === 'retiro' && r.name === prize.name)
    const window = reward ? formatWindow(reward.window_start, reward.window_end) : null
    return (
      <>
        <p className="rw-dialog-text">
          Se retira en la puerta, en una noche de Rio{window ? `, de ${window}` : ''}. Si ahora no es el horario, el QR te espera
          en Mi cuenta.
        </p>
        <Link href={`/canje/${prize.code}`} className="btn btn-primary btn-block">Ver mi QR</Link>
      </>
    )
  }
  if (prize.kind === 'entrada') {
    if (!entryEvents.some((e) => !e.taken)) {
      return (
        <>
          <p className="rw-dialog-text">{NO_ENTRY_DATES}</p>
          <Link href="/cuenta#canjes" className="btn btn-primary btn-block">Ir a Mi cuenta</Link>
        </>
      )
    }
    return (
      <>
        <p className="rw-dialog-text">Elegí la fecha ahora o más tarde, desde Mi cuenta. El QR queda a tu nombre.</p>
        <RewardClaimForm redemptionId={prize.id} entryEvents={entryEvents} onBusy={onBusy} />
      </>
    )
  }
  // El porcentaje, igual que el horario, sale del catálogo.
  const percent = catalog.find((r) => r.kind === 'descuento' && r.name === prize.name)?.discount_percent
  return (
    <>
      <p className="rw-dialog-text">
        {percent ? `Es un ${percent}% en una entrada. ` : ''}
        Se aplica al comprar en la web, antes de pagar. Hasta que lo uses, queda en Mi cuenta.
      </p>
      <Link href="/#eventos" className="btn btn-primary btn-block">Usar en una compra</Link>
    </>
  )
}
