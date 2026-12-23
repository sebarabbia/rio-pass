import { Logo } from '@/components/Logo'
import type { MyRewards } from '@/lib/rewards-shared'

/** La tarjeta de RIO REWARDS: saldo para canjear en grande y cómo viene la temporada. En /rewards y Mi cuenta. */
export function RewardBalance({ me, children }: { me: MyRewards; children?: React.ReactNode }) {
  return (
    <div className="rw-balance">
      <Logo className="rw-balance-logo" title="" />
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
      {/* Con puesto, el número ya lo dice todo. */}
      {(me.staff || !me.position) && (
        <p className="rw-balance-note">
          {me.staff
            ? 'Sos parte del equipo de Rio: sumás puntos, pero no competís en el ranking.'
            : 'Comprá tu anticipada o vení a la próxima fecha y entrás al ranking.'}
        </p>
      )}
      {children && <div className="rw-balance-actions">{children}</div>}
    </div>
  )
}
