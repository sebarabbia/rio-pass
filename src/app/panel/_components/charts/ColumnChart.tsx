import { ChartFrame } from './ChartFrame'
import { axisFormat, formatCount, niceScale, sum, xTicks } from './format'
import { tipAttrs, type TipRow } from './tip'

export type ColumnPart = { key: string; value: number }
export type Column = { key: string; label: string; title: string; parts: ColumnPart[] }

/**
 * Columnas (apiladas si hay más de una serie) sobre una línea de base, con un solo eje Y.
 * Las partes van de abajo hacia arriba en el orden dado; el color sale de pn-ch-c-<key>.
 * Solo la columna más alta lleva su cifra arriba; el resto queda en el cartel y la tabla.
 * Se dibuja con HTML (no SVG) para que el texto no se achique en el celular.
 */
export function ColumnChart({
  label,
  columns,
  names,
  formatValue = formatCount,
  money = false,
  anchor,
  hourly = false,
}: {
  /** Nombre del gráfico para lectores de pantalla. */
  label: string
  columns: Column[]
  /** Nombre de cada serie (por key) para el cartel. */
  names: Record<string, string>
  formatValue?: (n: number) => string
  /** Eje en pesos (deja más lugar a las etiquetas del eje). */
  money?: boolean
  /** Desde qué columna se cuentan las etiquetas del eje X (por defecto la última). */
  anchor?: number
  /** Etiquetas de a horas en punto (gráficos de media hora). */
  hourly?: boolean
}) {
  const totals = columns.map((c) => sum(c.parts.map((p) => Math.max(0, p.value))))
  const max = Math.max(0, ...totals)
  const { top, ticks } = niceScale(max)
  const tick = axisFormat(top)
  const xLabel = xTicks(columns.length, anchor ?? columns.length - 1, hourly)
  const peak = max > 0 ? totals.indexOf(max) : -1
  const stacked = Object.keys(names).length > 1
  const edge = Math.max(1, Math.round(columns.length * 0.2))
  // Con muchas columnas, la primera y la última etiqueta se alinean hacia adentro para no salirse.
  const crowded = columns.length > 4

  return (
    <ChartFrame label={label}>
      <div className="pn-ch-cols" data-money={money ? '' : undefined}>
        <div className="pn-ch-plot">
          {ticks.map((t) => (
            <div key={t} className={t === 0 ? 'pn-ch-grid is-base' : 'pn-ch-grid'} style={{ bottom: `${(t / top) * 100}%` }}>
              <span className="pn-ch-ytick">{tick(t)}</span>
            </div>
          ))}
          <div className="pn-ch-bands">
            {columns.map((column, i) => {
              const total = totals[i]
              const height = (total / top) * 100
              const rows: TipRow[] = column.parts.map((p) => [names[p.key] ?? p.key, formatValue(p.value), p.key])
              if (stacked) rows.push(['Total', formatValue(total)])
              return (
                <div key={column.key} className="pn-ch-band" {...tipAttrs({ t: column.title, r: rows })}>
                  <div className="pn-ch-col" data-anchor="" style={{ height: `${height}%` }}>
                    {total > 0 &&
                      column.parts
                        .filter((p) => p.value > 0)
                        .map((p) => (
                          <span key={p.key} className={`pn-ch-seg pn-ch-c-${p.key}`} style={{ flexGrow: p.value }} />
                        ))}
                  </div>
                  {i === peak && (
                    <span
                      className="pn-ch-peak"
                      data-align={crowded && i < edge ? 'start' : crowded && i >= columns.length - edge ? 'end' : undefined}
                      style={{ bottom: `${height}%` }}
                    >
                      {formatValue(total)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
        <div className="pn-ch-x">
          {columns.map((column, i) => {
            const show = xLabel(i)
            return (
              <span key={column.key} className="pn-ch-xcell">
                {show && (
                  <span
                    className={show === 'wide' ? 'pn-ch-xl is-wide' : 'pn-ch-xl'}
                    data-align={crowded && i === 0 ? 'start' : crowded && i === columns.length - 1 ? 'end' : undefined}
                  >
                    {column.label}
                  </span>
                )}
              </span>
            )
          })}
        </div>
      </div>
    </ChartFrame>
  )
}
