import Link from 'next/link'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import type { Enums } from '@/lib/database.types'
import { formatShortDay, formatTime } from '@/lib/format'
import { formatPoints, REDEMPTION_STATUS_LABEL, type RedemptionStatus, type RewardKind } from '@/lib/rewards-shared'
import { cancelRedemption } from './actions'

export type Redemption = {
  id: string
  user_id: string
  kind: RewardKind
  name: string
  points: number
  status: RedemptionStatus
  /** Si salió de una caja sorpresa, la caja. */
  parent_id: string | null
  created_at: string
  delivered_at: string | null
  used_at: string | null
  cancelled_at: string | null
  events: { name: string } | null
  /** Entrada libre: el QR de ingreso que se emitió. */
  tickets: { status: Enums<'ticket_status'> } | null
  person: { full_name: string | null; email: string | null } | null
  deliverer: { full_name: string | null } | null
  canceller: { full_name: string | null } | null
  /** Caja sorpresa: lo que tocó. */
  prize: { name: string; status: RedemptionStatus } | null
}

const STATUS_CHIP: Record<RedemptionStatus, string> = { pendiente: 'is-warn', entregado: 'is-ok', usado: '', cancelado: 'is-bad' }

const when = (iso: string | null) => (iso ? `${formatShortDay(iso)}, ${formatTime(iso)}` : null)
const personName = (r: Redemption) => r.person?.full_name || r.person?.email || 'Sin nombre'

/** Las mismas reglas que cancel_redemption: lo que ya se entregó o se usó no vuelve atrás. */
export function canCancel(r: Redemption) {
  if (r.status === 'pendiente') return true
  if (r.status !== 'usado') return false
  if (r.kind === 'entrada') return r.tickets?.status === 'valido'
  return r.kind === 'caja' && r.prize?.status === 'pendiente'
}

function cancelMessage(r: Redemption) {
  const ask = `¿Cancelar “${r.name}” de ${personName(r)}?`
  if (r.kind === 'caja') {
    return `${ask} Se le devuelven ${formatPoints(r.points)} y el premio que le tocó (${r.prize?.name}) deja de valer. No se puede deshacer.`
  }
  const voided = r.kind === 'descuento' ? 'El descuento deja de valer' : 'Su QR deja de valer'
  if (!r.parent_id) return `${ask} ${voided} y se le devuelven ${formatPoints(r.points)}. No se puede deshacer.`
  return r.status === 'pendiente'
    ? `${ask} ${voided}, pero no se devuelven puntos porque salió de una caja sorpresa. Para devolverlos, cancelá la caja en lugar del premio.`
    : `${ask} ${voided}. No se devuelven puntos porque salió de una caja sorpresa.`
}

/** Qué pasó con el canje: quién y cuándo lo entregó, o por qué sigue pendiente. */
function outcome(r: Redemption): (string | null | undefined)[] {
  switch (r.status) {
    case 'pendiente':
      if (r.kind === 'retiro') return ['Todavía no lo retiró']
      return [r.kind === 'entrada' ? 'Todavía no eligió la fecha' : 'Todavía no lo usó']
    case 'entregado':
      return [r.deliverer?.full_name ? `Lo entregó ${r.deliverer.full_name}` : 'Entregado en la puerta', when(r.delivered_at), r.events?.name]
    case 'cancelado':
      return [r.canceller?.full_name ? `Lo canceló ${r.canceller.full_name}` : 'Cancelado', when(r.cancelled_at)]
    case 'usado':
      if (r.kind === 'caja') {
        return [r.prize ? `Le tocó ${r.prize.name} (${REDEMPTION_STATUS_LABEL[r.prize.status].toLowerCase()})` : 'Caja abierta']
      }
      if (r.kind === 'entrada') {
        return [r.events ? `QR para ${r.events.name}` : 'QR emitido', r.tickets?.status === 'usado' ? 'Ya entró' : 'Todavía no entró']
      }
      return ['En una compra', when(r.used_at)]
  }
}

/** Lista de canjes. Sin `personHref` (en la ficha de una persona) no repite de quién es cada uno. */
export function RedemptionsTable({ rows, personHref }: { rows: Redemption[]; personHref?: (userId: string) => string }) {
  return (
    <div className="pn-table-wrap">
      <table className="pn-table is-stack gn-redemptions">
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            {personHref && <th scope="col">Persona</th>}
            <th scope="col">Premio</th>
            <th scope="col" className="is-num">Puntos</th>
            <th scope="col">Estado</th>
            <th scope="col">Entrega</th>
            <th scope="col" className="is-tight">
              <span className="gn-sr">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const [main, ...rest] = outcome(r)
            return (
              <tr key={r.id}>
                <td className="gn-nowrap gn-soft gn-rd-when">
                  <time dateTime={r.created_at}>{when(r.created_at)}</time>
                </td>
                {personHref && (
                  <td className="gn-rd-person">
                    <Link href={personHref(r.user_id)} className="pn-row-link gn-break">
                      {personName(r)}
                    </Link>
                  </td>
                )}
                <td className="gn-rd-prize">
                  <span className="gn-name gn-break">{r.name}</span>
                  {r.parent_id && <span className="pn-cell-sub">Salió de una caja sorpresa</span>}
                </td>
                <td className="is-num gn-rd-points" data-label="Puntos">
                  {r.points.toLocaleString('es-AR')}
                </td>
                <td className="gn-rd-status">
                  <span className={`pn-chip ${STATUS_CHIP[r.status]}`}>{REDEMPTION_STATUS_LABEL[r.status]}</span>
                </td>
                <td className="gn-soft">
                  <span className="gn-break">{main}</span>
                  {rest.filter(Boolean).map((line) => (
                    <span key={line} className="pn-cell-sub gn-break">
                      {line}
                    </span>
                  ))}
                </td>
                <td className="is-tight gn-rd-act">
                  {canCancel(r) && (
                    <ActionForm
                      action={cancelRedemption}
                      success="Canje cancelado"
                      error="No se pudo cancelar el canje. Recargá la página y probá de nuevo."
                      className="gn-row-actions"
                    >
                      <input type="hidden" name="id" value={r.id} />
                      <ConfirmSubmit message={cancelMessage(r)} className="pn-btn is-danger is-sm">
                        Cancelar
                        <span className="gn-sr">
                          {' '}
                          {r.name} de {personName(r)}
                        </span>
                      </ConfirmSubmit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
