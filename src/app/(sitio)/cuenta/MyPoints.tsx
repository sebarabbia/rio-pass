import { Link } from '@/components/Link'
import { RewardBalance } from '@/components/RewardBalance'
import { formatShortDay } from '@/lib/format'
import { REASON_LABELS, type MyRewards, type PointsReason } from '@/lib/rewards-shared'

export type Movement = {
  id: number
  points: number
  reason: PointsReason
  note: string | null
  created_at: string
  events: { name: string } | null
}

/** Saldo y últimos movimientos de la cuenta. `me` es null si no se pudieron cargar. */
export function MyPoints({ me, movements }: { me: MyRewards | null; movements: Movement[] }) {
  return (
    <section className="section-block" aria-labelledby="puntos">
      <h2 id="puntos" className="block-title">Mis puntos</h2>
      {me ? (
        <RewardBalance me={me}>
          <Link href="/rewards" className="btn btn-secondary">Ver premios</Link>
          <Link href="/rewards#ranking" className="btn btn-secondary">Ver ranking</Link>
        </RewardBalance>
      ) : (
        <div className="empty">
          <p className="empty-title">No pudimos cargar tus puntos</p>
          <p>Siguen guardados. Probá de nuevo en un rato.</p>
        </div>
      )}
      {movements.length > 0 && (
        <details className="past-tickets">
          <summary>Últimos movimientos</summary>
          <ul className="list movements">
            {movements.map((m) => (
              <li key={m.id} className="movement">
                <span className={`movement-points${m.points < 0 ? ' is-negative' : ''}`}>
                  {m.points > 0 ? '+' : ''}
                  {m.points.toLocaleString('es-AR')}
                </span>
                <span className="movement-text">{movementText(m)}</span>
                <span className="movement-date">{formatShortDay(m.created_at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

// La nota que escribe la base: en unas es el detalle y en otras repite el nombre del movimiento.
const NOTE_IS_DETAIL: PointsReason[] = ['canje', 'ajuste', 'premio']
const NOTE_IS_TITLE: PointsReason[] = ['racha', 'invitado_rrpp', 'canje_devolucion']

function movementText({ reason, note, events }: Movement) {
  const title = (NOTE_IS_TITLE.includes(reason) && note) || REASON_LABELS[reason]
  return [title, events?.name, NOTE_IS_DETAIL.includes(reason) ? note : null].filter(Boolean).join(' · ')
}
