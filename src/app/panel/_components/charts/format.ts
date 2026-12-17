// Cuentas y textos de los gráficos del panel (sin dependencias: sirve en server y cliente).

const intFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })

/** 1234 -> "1.234" */
export function formatCount(n: number) {
  return intFormat.format(n)
}

/** 1.500.000 -> "1,5 M"; 12.000 -> "12 mil"; debajo de 10.000 va completo. */
export function formatCompact(n: number) {
  const abs = Math.abs(n)
  if (abs >= 1e6) return `${oneDecimal.format(n / 1e6)} M`
  if (abs >= 1e4) return `${oneDecimal.format(n / 1e3)} mil`
  return intFormat.format(n)
}

/** Un solo estilo por eje: completo, en miles o en millones según el tope. */
export function axisFormat(top: number): (n: number) => string {
  if (top >= 1e6) return (n) => (n === 0 ? '0' : `${oneDecimal.format(n / 1e6)} M`)
  if (top >= 1e4) return (n) => (n === 0 ? '0' : `${oneDecimal.format(n / 1e3)} mil`)
  return (n) => intFormat.format(n)
}

/** Parte de un total: "46%", "<1%" o "0%" (nunca NaN). */
export function formatShare(part: number, whole: number) {
  if (!(whole > 0) || !(part > 0)) return '0%'
  const pct = (part / whole) * 100
  return pct < 1 ? '<1%' : `${Math.round(pct)}%`
}

export function sum(values: number[]) {
  return values.reduce((total, n) => total + n, 0)
}

/** "1 compra" / "3 compras" */
export function plural(n: number, one: string, many: string) {
  return `${formatCount(n)} ${n === 1 ? one : many}`
}

/**
 * Escala del eje Y con marcas redondas (1, 2, 2,5 o 5 × 10^n) y paso entero.
 * Con máximo 0 devuelve 0–1 para no dividir por cero.
 */
export function niceScale(max: number, count = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] }
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const f = raw / pow
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 && pow >= 10 ? 2.5 : f <= 5 ? 5 : 10) * pow
  step = Math.max(1, Math.round(step))
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let t = 0; t <= top; t += step) ticks.push(t)
  return { top, ticks }
}

/**
 * Qué etiquetas del eje X se muestran para no pisarse: "all" siempre, "wide" solo si
 * el gráfico es ancho. Se cuentan desde `anchor` (p. ej. el último día o una hora en punto);
 * con `even` el paso es par (de a horas en los gráficos de media hora).
 */
export function xTicks(n: number, anchor: number, even = false) {
  const stepFor = (maxLabels: number) => {
    let k = Math.max(1, Math.ceil(n / maxLabels))
    if (even && k > 1 && k % 2) k += 1
    return k
  }
  const wide = stepFor(8)
  const narrow = wide * Math.max(1, Math.ceil(stepFor(4) / wide))
  return (i: number): 'all' | 'wide' | null => {
    const d = Math.abs(i - anchor)
    if (d % narrow === 0) return 'all'
    if (d % wide === 0) return 'wide'
    return null
  }
}

// ----------------------------------------------------------------- Fechas (hora argentina)
// Los días y las medias horas ya vienen en hora argentina desde la base: se cuentan
// como UTC "de mentira" para sumar días sin que la zona del servidor los corra.

const DAY = 86_400_000
const SLOT = 30 * 60_000
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const SLOT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

function parseDay(day: string): number | null {
  const m = DAY_RE.exec(day)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

function parseSlot(slot: string): number | null {
  const m = SLOT_RE.exec(slot)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "10 ene" */
export function shortDay(t: number) {
  const d = new Date(t)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

/** "vie 10 ene" */
export function weekdayDay(t: number) {
  return `${WEEKDAYS[new Date(t).getUTCDay()]} ${shortDay(t)}`
}

/** "23:30" */
export function clock(t: number) {
  const d = new Date(t)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

export type DayBin<T> = { key: string; start: number; label: string; title: string; rows: T[] }

/**
 * Agrupa filas por día, con los días sin movimiento en cero entre el primero y el último.
 * Si el período es largo (más de `maxDays`), agrupa por semana (de lunes a domingo).
 */
export function dayBins<T extends { day: string }>(rows: T[], maxDays = 62): { weekly: boolean; bins: DayBin<T>[] } {
  const dated = rows.flatMap((row) => {
    const t = parseDay(row.day)
    return t === null ? [] : [{ t, row }]
  })
  if (!dated.length) return { weekly: false, bins: [] }
  const first = Math.min(...dated.map((d) => d.t))
  const last = Math.max(...dated.map((d) => d.t))
  const weekly = (last - first) / DAY + 1 > maxDays
  const start = weekly ? first - ((new Date(first).getUTCDay() + 6) % 7) * DAY : first
  const step = weekly ? 7 * DAY : DAY
  const bins: DayBin<T>[] = []
  for (let t = start; t <= last; t += step) {
    bins.push({ key: String(t), start: t, label: shortDay(t), title: weekly ? `Semana del ${shortDay(t)}` : weekdayDay(t), rows: [] })
  }
  for (const { t, row } of dated) bins[Math.floor((t - start) / step)]?.rows.push(row)
  return { weekly, bins }
}

export type SlotPoint = { t: number; count: number; day: string; range: string }
export type SlotBin = { key: string; label: string; title: string; count: number }

/**
 * Ingresos por media hora. Si hay lecturas sueltas en otro horario (pruebas de otro día,
 * por ejemplo), el gráfico muestra la tanda con más ingresos y avisa cuántos quedaron afuera.
 */
export function slotBins(rows: { slot: string; count: number }[]): { bins: SlotBin[]; points: SlotPoint[]; outside: number } {
  const points: SlotPoint[] = rows
    .flatMap((row) => {
      const t = parseSlot(row.slot)
      return t === null || !(row.count > 0) ? [] : [{ t, count: row.count, day: weekdayDay(t), range: `${clock(t)} a ${clock(t + SLOT)}` }]
    })
    .sort((a, b) => a.t - b.t)
  if (!points.length) return { bins: [], points, outside: 0 }

  // Tandas separadas por más de 6 horas sin ingresos.
  const groups: SlotPoint[][] = []
  for (const point of points) {
    const group = groups[groups.length - 1]
    if (group && point.t - group[group.length - 1].t <= 6 * 60 * 60_000) group.push(point)
    else groups.push([point])
  }
  const total = (group: SlotPoint[]) => sum(group.map((p) => p.count))
  const main = groups.reduce((best, group) => (total(group) > total(best) ? group : best))

  const counts = new Map(main.map((p) => [p.t, p.count]))
  const bins: SlotBin[] = []
  for (let t = main[0].t; t <= main[main.length - 1].t; t += SLOT) {
    bins.push({ key: String(t), label: clock(t), title: `${clock(t)} a ${clock(t + SLOT)}`, count: counts.get(t) ?? 0 })
  }
  return { bins, points, outside: total(points) - total(main) }
}
