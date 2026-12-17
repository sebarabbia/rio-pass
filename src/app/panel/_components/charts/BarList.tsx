import { ChartFrame } from './ChartFrame'
import { sum } from './format'
import { tipAttrs, type Tip } from './tip'

export type BarRow = {
  key: string
  name: string
  /** Aclaración corta al lado del nombre (p. ej. "Quitado"). */
  badge?: string
  /** Cifra a la derecha del nombre. */
  figure: string
  note?: string
  /** Partes de la barra, de izquierda a derecha; el color sale de pn-ch-c-<key>. */
  parts: { key: string; value: number }[]
  /** Tope de la fila (p. ej. el cupo de venta): se dibuja como un riel claro con una marca al final. */
  marker?: number | null
  tip: Tip
}

function rowTotal(row: Pick<BarRow, 'parts'>) {
  return sum(row.parts.map((p) => Math.max(0, p.value)))
}

/** La marca que se dibuja (o null): solo si es positiva y no queda a más de 4 veces de la barra más larga. */
export function drawnMarker(marker: number | null | undefined, maxTotal: number) {
  if (!marker || !(marker > 0)) return null
  return maxTotal > 0 && marker > maxTotal * 4 ? null : marker
}

/** ¿Alguna fila muestra su marca? (para sumar la referencia a la leyenda). */
export function hasDrawnMarker(rows: Pick<BarRow, 'parts' | 'marker'>[]) {
  const maxTotal = Math.max(0, ...rows.map(rowTotal))
  return rows.some((row) => drawnMarker(row.marker, maxTotal) !== null)
}

/**
 * Barras horizontales (apiladas) en una misma escala, una por fila con su nombre y su cifra.
 * Si un tope queda muy lejos de todas las barras (más de 4 veces), no estira la escala:
 * se omite y el número queda en el texto de la fila.
 */
export function BarList({ label, rows }: { label: string; rows: BarRow[] }) {
  const totals = rows.map(rowTotal)
  const maxTotal = Math.max(0, ...totals)
  const markers = rows.map((row) => drawnMarker(row.marker, maxTotal))
  const top = Math.max(maxTotal, ...markers.map((m) => m ?? 0)) || 1

  return (
    <ChartFrame label={label}>
      <ul className="pn-ch-hbars">
        {rows.map((row, i) => {
          const total = totals[i]
          const marker = markers[i]
          return (
            <li key={row.key} className="pn-ch-hrow" {...tipAttrs(row.tip)}>
              <div className="pn-ch-hhead">
                <span className="pn-ch-hname">
                  {row.name}
                  {row.badge && <span className="pn-chip">{row.badge}</span>}
                </span>
                <span className="pn-ch-hfig">{row.figure}</span>
              </div>
              <div className="pn-ch-htrack" data-anchor="">
                {marker !== null && <span className="pn-ch-hquota" style={{ width: `${(marker / top) * 100}%` }} />}
                <div className="pn-ch-hbar" style={{ width: `${(total / top) * 100}%` }}>
                  {total > 0 &&
                    row.parts
                      .filter((p) => p.value > 0)
                      .map((p) => <span key={p.key} className={`pn-ch-hseg pn-ch-c-${p.key}`} style={{ flexGrow: p.value }} />)}
                </div>
                {marker !== null && <span className="pn-ch-hmark" style={{ left: `${(marker / top) * 100}%` }} />}
              </div>
              {row.note && <p className="pn-ch-hnote">{row.note}</p>}
            </li>
          )
        })}
      </ul>
    </ChartFrame>
  )
}
