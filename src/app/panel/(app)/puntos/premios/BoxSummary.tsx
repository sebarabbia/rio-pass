import { formatPoints } from '@/lib/rewards-shared'
import type { Reward } from './fields'

const percent = new Intl.NumberFormat('es-AR', { style: 'percent', maximumFractionDigits: 1 })
const oneDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })

/** 0,2 -> "20%"; lo que no llega a 0,1% no se muestra como "0%". */
export function formatChance(chance: number) {
  return chance > 0 && chance < 0.001 ? 'menos de 0,1%' : percent.format(chance).replace(/\s/g, '')
}

/** El valor medio redondeado; con un decimal si queda tan cerca del costo que el entero confunde. */
function formatExpected(expected: number, cost: number) {
  return Math.abs(expected - cost) < 1 ? oneDecimal.format(expected) : Math.round(expected).toLocaleString('es-AR')
}

type Props = {
  boxes: Reward[]
  odds: { reward: Reward; chance: number }[]
  /** Valor medio de lo que entrega una caja, en puntos. */
  expected: number
}

/** Qué sale en la caja sorpresa, con qué probabilidad y si le conviene a Rio. */
export function BoxSummary({ boxes, odds, expected }: Props) {
  const sorted = [...odds].sort((a, b) => b.chance - a.chance || a.reward.points - b.reward.points)

  return (
    <section id="caja" className="pn-panel" aria-labelledby="h-caja">
      <div className="pn-panel-head">
        <h2 id="h-caja" className="pn-panel-title">
          Caja sorpresa
        </h2>
        <p className="pn-panel-note">El cliente no ve estas probabilidades: solo qué premios le pueden tocar.</p>
      </div>

      {boxes.length === 0 && <p className="pn-muted">No hay ninguna caja en el catálogo. Para ofrecerla, creá un premio de tipo “Caja sorpresa”.</p>}

      {sorted.length === 0 ? (
        <p className="pn-muted">
          Hoy no puede salir ningún premio, así que la caja aparece agotada. Subí “Qué tan seguido sale en la caja sorpresa” en algún
          premio activo y con stock.
        </p>
      ) : (
        <>
          {boxes.map((box) => (
            <p key={box.id}>
              <strong>{box.name}</strong>
              {!box.is_active && ' (pausada)'}: cuesta {formatPoints(box.points)} y entrega en promedio {formatExpected(expected, box.points)}:{' '}
              {expected < box.points ? 'a favor de Rio.' : expected > box.points ? 'en contra de Rio.' : 'sale pareja.'}
            </p>
          ))}
          <ul className="gn-odds" aria-label="Probabilidad de cada premio">
            {sorted.map(({ reward, chance }) => (
              <li key={reward.id}>
                <span className="gn-odds-name">
                  {reward.name} <span className="pn-muted pn-small">{formatPoints(reward.points)}</span>
                </span>
                <span className="gn-odds-chance">{formatChance(chance)}</span>
                <span className="gn-odds-track" aria-hidden="true">
                  <span style={{ width: `${chance * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="pn-hint">Se calcula con los premios activos y con stock. Si pausás uno o se agota, los demás salen más seguido.</p>
        </>
      )}
    </section>
  )
}
