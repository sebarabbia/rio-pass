import type { EarnRule } from '@/lib/rewards-shared'

/** Todas las acciones que suman, con sus puntos (salen de las reglas del panel). */
export function RewardEarn({ rules }: { rules: EarnRule[] }) {
  return (
    <ul className="rw-earn">
      {rules.map((rule) => (
        <li key={rule.key} className="rw-earn-row">
          <span className="rw-earn-points">
            +{rule.points.toLocaleString('es-AR')}
            <span className="rw-sr"> puntos: </span>
          </span>
          <span className="rw-earn-body">
            <span className="rw-earn-title">{rule.title}</span>
            <span className="rw-earn-detail">{rule.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
