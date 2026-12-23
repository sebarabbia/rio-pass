import Link from 'next/link'
import type { Database } from '@/lib/database.types'

export type AdminRankingRow = Database['public']['Functions']['admin_rewards_ranking']['Returns'][number]

/** Tope de filas que devuelve admin_rewards_ranking. */
export const RANKING_LIMIT = 500

/** Ranking de la temporada con contacto y saldo. `personHref` arma el link al detalle. */
export function RankingTable({ rows, personHref }: { rows: AdminRankingRow[]; personHref: (userId: string) => string }) {
  return (
    <div className="pn-table-wrap">
      <table className="pn-table is-stack is-tap gn-ranking">
        <thead>
          <tr>
            <th scope="col" className="is-tight">Puesto</th>
            <th scope="col">Nombre</th>
            <th scope="col" className="is-num">Puntos</th>
            <th scope="col" className="is-num">Asistencias</th>
            <th scope="col" className="is-num">Para canjear</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.user_id}>
              <td className="is-tight gn-rank-pos">
                <span className="gn-pos">{r.pos}</span>
              </td>
              <td>
                <span className="gn-person-name">
                  <Link href={personHref(r.user_id)} className="pn-row-link gn-break">
                    {r.full_name || 'Sin nombre'}
                  </Link>
                  {r.is_rrpp && <span className="pn-chip">RRPP</span>}
                </span>
                {r.email && <span className="pn-cell-sub gn-break">{r.email}</span>}
                {r.phone && <span className="pn-cell-sub gn-none">{r.phone}</span>}
              </td>
              <td className="is-num gn-rank-points">
                <strong>{r.points.toLocaleString('es-AR')}</strong>
              </td>
              <td className="is-num gn-none">
                {r.attendances}
              </td>
              <td className="is-num gn-soft" data-label="Para canjear">
                {r.balance.toLocaleString('es-AR')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
