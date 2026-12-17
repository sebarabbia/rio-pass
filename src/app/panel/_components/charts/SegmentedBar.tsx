import { ChartFrame } from './ChartFrame'
import { formatCount, formatShare, sum } from './format'
import { tipAttrs } from './tip'

export type Segment = { key: string; name: string; value: number }

/**
 * Barra alta (28px) de un total partido en bloques, con el porcentaje adentro de cada
 * bloque cuando entra (si el bloque es angosto, el número queda en el cartel y la tabla).
 */
export function SegmentedBar({
  label,
  segments,
  shareOf = 'Del total',
}: {
  label: string
  segments: Segment[]
  /** Cómo se llama el porcentaje en el cartel (p. ej. "De la capacidad"). */
  shareOf?: string
}) {
  const whole = sum(segments.map((s) => Math.max(0, s.value)))
  const shown = segments.filter((s) => s.value > 0)

  return (
    <ChartFrame label={label}>
      <div className="pn-ch-segbar">
        {shown.map((s) => {
          const share = formatShare(s.value, whole)
          return (
            <div
              key={s.key}
              className={`pn-ch-part pn-ch-c-${s.key}`}
              style={{ flexGrow: s.value }}
              {...tipAttrs({ t: s.name, r: [['Cantidad', formatCount(s.value), s.key], [shareOf, share]] })}
            >
              <span className="pn-ch-partlabel">{share}</span>
            </div>
          )
        })}
      </div>
    </ChartFrame>
  )
}
