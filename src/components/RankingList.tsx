import type { RankingRow } from '@/lib/rewards-shared'

/** Lista del ranking, con nombre completo. Marca el podio y la fila propia. */
export function RankingList({ rows, compact = false }: { rows: RankingRow[]; compact?: boolean }) {
  return (
    <ol className={`ranking${compact ? ' is-compact' : ''}`}>
      {rows.map((row) => (
        <li key={row.pos} className="ranking-item">
          <div className={`ranking-row${row.pos <= 3 ? ' is-podium' : ''}${row.is_me ? ' is-me' : ''}`}>
            <span className="ranking-pos">{row.pos}</span>
            <span className="ranking-name">
              {row.name}
              {row.is_me && <span className="ranking-you">Vos</span>}
            </span>
            <span className="ranking-points">
              {row.points.toLocaleString('es-AR')}
              <small> pts</small>
            </span>
          </div>
        </li>
      ))}
    </ol>
  )
}
