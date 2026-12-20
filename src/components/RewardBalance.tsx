import type { MyRewards } from '@/lib/rewards-shared'

/** Saldo para canjear en grande y cómo viene la temporada. Lo usan /rewards y Mi cuenta. */
export function RewardBalance({ me, children }: { me: MyRewards; children?: React.ReactNode }) {
  return (
    <div className="rw-balance">
      <p className="rw-balance-main">
        <span className="rw-balance-label">Tenés</span>{' '}
        <strong className="rw-balance-value">{me.balance.toLocaleString('es-AR')}</strong>{' '}
        <span className="rw-balance-label">{me.balance === 1 ? 'punto' : 'puntos'} para canjear</span>
      </p>
      {me.season_id && (
        <dl className="rw-balance-stats">
          {/* El personal de Rio suma puntos, pero no compite. */}
          {!me.staff && (
            <div>
              <dt>Tu puesto</dt>
              <dd>{me.position ? `#${me.position}` : '–'}</dd>
            </div>
          )}
          <div>
            <dt>Puntos de la temporada</dt>
            <dd>{me.season_points.toLocaleString('es-AR')}</dd>
          </div>
        </dl>
      )}
      <p className="rw-balance-note">{standingText(me)}</p>
      {children && <div className="rw-balance-actions">{children}</div>}
    </div>
  )
}

function standingText(me: MyRewards) {
  if (me.staff) return 'Sos parte del equipo de Rio: sumás puntos, pero no competís en el ranking.'
  if (me.position === 1) return `Vas primero entre ${me.players}. ¡Que no te alcancen!`
  if (me.position) return `Estás #${me.position} de ${me.players} en el ranking de la temporada.`
  return 'Comprá tu anticipada o vení a la próxima fecha y entrás al ranking.'
}
