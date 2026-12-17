// Lo que muestra cada marca de un gráfico al pasar el mouse o recorrerlo con el teclado.
// Viaja como JSON en data-tip (lo lee ChartFrame) y como title (sin JavaScript).

/** [nombre de la serie, valor ya formateado, clave de color (opcional)] */
export type TipRow = [label: string, value: string, key?: string]
export type Tip = { t: string; r: TipRow[] }

export function tipText(tip: Tip) {
  return [tip.t, ...tip.r.map(([label, value]) => `${label}: ${value}`)].join('\n')
}

export function tipAttrs(tip: Tip) {
  return { 'data-tip': JSON.stringify(tip), title: tipText(tip) }
}
