import { RankingList } from '@/components/RankingList'
import type { RankingRow } from '@/lib/rewards-shared'

/** Puestos a la vista; el resto va plegado para no alejar lo que sigue en la página. */
const VISIBLE = 10

/**
 * Ranking único de la temporada: podio en grande y el resto en lista. Si la persona quedó
 * más abajo de lo que está a la vista, su fila se repite al final. `mine`: su fila cuando
 * ni siquiera vino en `rows`.
 */
export function RewardRanking({ rows, mine = null }: { rows: RankingRow[]; mine?: RankingRow | null }) {
  if (rows.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">Todavía nadie sumó puntos</p>
        <p>El ranking se arma con las entradas anticipadas y los ingresos de cada noche.</p>
      </div>
    )
  }
  const rest = rows.slice(VISIBLE)
  const below = mine ?? rest.find((r) => r.is_me) ?? null
  return (
    <div className="rw-ranking">
      <ol className="podium">
        {rows.slice(0, 3).map((row) => (
          <li key={row.pos} className={`podium-item is-${row.pos}${row.is_me ? ' is-me' : ''}`}>
            <span className="podium-pos">{row.pos}</span>
            <span className="podium-name">
              {row.name}
              {row.is_me && <span className="ranking-you">Vos</span>}
            </span>
            <span className="podium-points">
              {row.points.toLocaleString('es-AR')} <small>pts</small>
            </span>
          </li>
        ))}
      </ol>
      {rows.length > 3 && <RankingList rows={rows.slice(3, VISIBLE)} />}
      {below && (
        <div className="rw-ranking-mine">
          <p className="rw-ranking-gap">Tu puesto</p>
          <RankingList rows={[below]} />
        </div>
      )}
      {rest.length > 0 && (
        <details className="rw-more">
          <summary>Ver hasta el puesto {rest[rest.length - 1].pos}</summary>
          <RankingList rows={rest} />
        </details>
      )}
      <p className="muted small rw-ranking-note">A igual puntaje, va primero quien llegó antes a ese total.</p>
    </div>
  )
}
