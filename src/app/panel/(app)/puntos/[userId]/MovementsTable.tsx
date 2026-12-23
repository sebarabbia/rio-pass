import { formatShortDay, formatTime } from '@/lib/format'
import { REASON_LABELS, type PointsReason } from '@/lib/rewards-shared'

export type Movement = {
  id: number
  points: number
  reason: PointsReason
  note: string | null
  created_at: string
  events: { name: string } | null
  creator: { full_name: string | null } | null
}

// REASON_LABELS le habla a la persona ("tu cuenta"): acá los lee el organizador.
const LABEL: Record<PointsReason, string> = { ...REASON_LABELS, registro: 'Creó su cuenta', invitado_rrpp: 'Entró un invitado' }

// Estas notas las escribe la base para la persona y repiten el motivo.
const REPEATED_NOTE: PointsReason[] = ['registro', 'compra', 'asistencia_perfecta', 'qr_extra', 'devolucion']

/** Familias: lo que suma en verde, lo que resta en rojo y los canjes (que no tocan el ranking) en gris. */
function chipClass({ reason, points }: Movement) {
  if (reason === 'canje' || reason === 'canje_devolucion') return ''
  return points < 0 ? 'is-bad' : 'is-ok'
}

export function MovementsTable({ rows }: { rows: Movement[] }) {
  return (
    <div className="pn-table-wrap">
      <table className="pn-table is-stack gn-moves">
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Motivo</th>
            <th scope="col">Detalle</th>
            <th scope="col" className="is-num">Puntos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => {
            const note = m.note && !REPEATED_NOTE.includes(m.reason) ? m.note : null
            const creator = m.creator?.full_name ? `Cargado por ${m.creator.full_name}` : null
            return (
              <tr key={m.id}>
                <td className="gn-nowrap gn-soft gn-mv-when">
                  <time dateTime={m.created_at}>
                    {formatShortDay(m.created_at)}, {formatTime(m.created_at)}
                  </time>
                </td>
                <td className="gn-mv-reason">
                  <span className={`pn-chip ${chipClass(m)}`}>{LABEL[m.reason]}</span>
                </td>
                <td>
                  {note && <span className="gn-line gn-break">{note}</span>}
                  {m.events?.name && <span className={`${note ? 'pn-cell-sub' : 'gn-line'} gn-break`}>{m.events.name}</span>}
                  {creator && <span className="pn-cell-sub gn-break">{creator}</span>}
                </td>
                <td className="is-num gn-mv-points">
                  <strong className={m.points < 0 ? 'gn-negative' : undefined}>
                    {m.points > 0 ? '+' : ''}
                    {m.points.toLocaleString('es-AR')}
                  </strong>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
