import { Link } from '@/components/Link'
import { RewardClaim } from '@/components/RewardClaim'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { formatShortDay, formatShortNight, formatTime } from '@/lib/format'
import {
  formatPoints,
  formatWindow,
  NO_ENTRY_DATES,
  REDEMPTION_STATUS_LABEL,
  type RedemptionStatus,
  type RewardKind,
} from '@/lib/rewards-shared'

export type RedemptionRow = {
  id: string
  kind: RewardKind
  name: string
  code: string
  status: RedemptionStatus
  points: number
  discount_percent: number | null
  parent_id: string | null
  created_at: string
  delivered_at: string | null
  events: { name: string; starts_at: string } | null
  tickets: { code: string; status: 'valido' | 'usado' | 'anulado' } | null
}

/** Horario de retiro de cada canje sin usar. */
export type RedemptionWindow = { redemption_id: string; window_start: string | null; window_end: string | null }

/** Premios canjeados: primero los que falta usar, con lo que hay que hacer; el resto, plegado. */
export function MyRedemptions({
  redemptions,
  windows,
  entryEvents,
}: {
  redemptions: RedemptionRow[]
  windows: RedemptionWindow[]
  entryEvents: EntryOption[]
}) {
  if (redemptions.length === 0) return null
  const pending = redemptions.filter((r) => r.status === 'pendiente')
  const closed = redemptions.filter((r) => r.status !== 'pendiente')
  const canChoose = entryEvents.some((e) => !e.taken)
  return (
    <section className="section-block" aria-labelledby="canjes">
      <h2 id="canjes" className="block-title">Mis canjes</h2>
      {pending.length > 0 ? (
        <ul className="list">
          {pending.map((r) => (
            <li key={r.id} className="card rw-redemption">
              <div>
                <p className="card-title">{r.name}</p>
                <p className="muted">{howToUse(r, windows.find((w) => w.redemption_id === r.id), canChoose)}</p>
              </div>
              <PendingAction redemption={r} entryEvents={entryEvents} canChoose={canChoose} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No tenés premios sin usar.</p>
      )}
      {closed.length > 0 && (
        <details className="past-tickets">
          <summary>Ver anteriores ({closed.length})</summary>
          <ul className="list">
            {closed.map((r) => (
              <li key={r.id} className="card row">
                <div>
                  <p className="card-title">{r.name}</p>
                  <p className="muted">{closedDetail(r)}</p>
                  {r.tickets?.status === 'valido' && (
                    <Link href={`/qr/${r.tickets.code}`} className="link-hint rw-qr-link">Ver QR →</Link>
                  )}
                </div>
                <span className={`pill ${r.status === 'cancelado' ? 'pill-bad' : 'pill-muted'}`}>{statusLabel(r)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function PendingAction({ redemption, entryEvents, canChoose }: { redemption: RedemptionRow; entryEvents: EntryOption[]; canChoose: boolean }) {
  switch (redemption.kind) {
    case 'retiro':
      return <Link href={`/canje/${redemption.code}`} className="btn btn-secondary btn-sm">Ver QR</Link>
    case 'entrada':
      return canChoose && <RewardClaim redemptionId={redemption.id} entryEvents={entryEvents} />
    case 'descuento':
      return <Link href="/#eventos" className="btn btn-secondary btn-sm">Usar en una compra</Link>
    case 'caja':
      return null // se abre al canjearla: nunca queda sin usar
  }
}

function howToUse(r: RedemptionRow, hours: RedemptionWindow | undefined, canChoose: boolean) {
  const window = formatWindow(hours?.window_start ?? null, hours?.window_end ?? null)
  const how = {
    retiro: `Se retira en la puerta, en una noche de Rio${window ? `, de ${window}` : ''}.`,
    entrada: canChoose ? 'Falta elegir la fecha.' : NO_ENTRY_DATES,
    descuento: `${r.discount_percent ? `${r.discount_percent}% en una entrada. ` : ''}Se aplica antes de pagar.`,
    caja: '',
  }[r.kind]
  return r.parent_id ? `Te tocó en la caja sorpresa. ${how}` : how
}

function closedDetail(r: RedemptionRow) {
  const when =
    r.kind === 'entrada' && r.events
      ? `${r.events.name}, ${formatShortNight(r.events.starts_at)}`
      : r.delivered_at
        ? `${formatShortDay(r.delivered_at)}, ${formatTime(r.delivered_at)} h`
        : formatShortDay(r.created_at)
  return `${when} · ${r.parent_id ? 'De la caja sorpresa' : formatPoints(r.points)}`
}

/** "Usado" confunde en una entrada que todavía no se usó en la puerta y en una caja. */
function statusLabel({ kind, status }: RedemptionRow) {
  if (status === 'usado' && kind === 'entrada') return 'Canjeada'
  if (status === 'usado' && kind === 'caja') return 'Abierta'
  return REDEMPTION_STATUS_LABEL[status]
}
