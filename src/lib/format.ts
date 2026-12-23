// Rio está en Paraná (Entre Ríos): todas las fechas se muestran y se cargan en
// hora de Argentina, sin importar la zona horaria del celular o del servidor.
export const TIME_ZONE = 'America/Argentina/Buenos_Aires'
const AR_OFFSET = '-03:00' // Argentina no usa horario de verano.

const dayFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' })
const longFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const capital = (text: string) => text.charAt(0).toLocaleUpperCase('es-AR') + text.slice(1)

/** "Sáb 20 dic" */
export function formatShortDay(iso: string) {
  return capital(dayFormat.format(new Date(iso)).replace(/[.,]/g, ''))
}

/** "Sábado 20 de diciembre de 2026" */
export function formatLongDay(iso: string) {
  return capital(longFormat.format(new Date(iso)).replace(',', ''))
}

/** "Sáb 20 dic · 23:30 h" (listas) */
export const formatShortWhen = (iso: string) => `${formatShortDay(iso)} · ${formatTime(iso)}\u00a0h`

/** "Sábado 20 de diciembre de 2026 · 23:30 h" (páginas de una fecha, compra o entrada) */
export const formatLongWhen = (iso: string) => `${formatLongDay(iso)} · ${formatTime(iso)}\u00a0h`

/** "23:30" */
export function formatTime(iso: string) {
  return timeFormat.format(new Date(iso))
}

/** ISO -> { date: "2026-12-20", time: "23:30" } en hora argentina (para inputs). */
export function toLocalInputs(iso: string) {
  const parts = Object.fromEntries(partsFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** "2026-12-20" + "23:30" (hora argentina) -> ISO con zona. */
export function fromLocalInputs(date: string, time: string) {
  return new Date(`${date}T${time}:00${AR_OFFSET}`).toISOString()
}

/** "Apertura de Temporada!" -> "apertura-de-temporada" */
export function slugify(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

export function firstName(fullName: string) {
  return capital(fullName.trim().split(/\s+/)[0] ?? '')
}

const partFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' })

/** "2027-01-15T…" -> { day: "15", month: "ene", weekday: "vie" } (hora argentina), para diagramar la fecha en grande. */
export function dateParts(iso: string) {
  const parts = Object.fromEntries(partFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  const clean = (v: string | undefined) => (v ?? '').replace(/\./g, '')
  return { day: clean(parts.day), month: clean(parts.month), weekday: clean(parts.weekday) }
}

const moneyFormat = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2, minimumFractionDigits: 0 })

/** 5000 -> "$ 5.000" (pesos argentinos). */
export function formatMoney(amount: number | string) {
  return moneyFormat.format(Number(amount))
}

/** "2027-01-15T23:30" (input datetime-local, hora argentina) -> ISO, o null si está vacío. */
export function fromLocalDateTime(value: string) {
  const [date, time] = value.split('T')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(time ?? '')) return null
  return fromLocalInputs(date, time)
}

/** ISO -> "2027-01-15T23:30" (hora argentina) para un input datetime-local. */
export function toLocalDateTime(iso: string | null) {
  if (!iso) return ''
  const { date, time } = toLocalInputs(iso)
  return `${date}T${time}`
}
