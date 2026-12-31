// Textos y lecturas de los tickets, compartidos entre el panel (cliente) y las acciones (servidor).
// El cargo y el precio del ticket amigo salen de lib/sales-shared, igual que en la compra.
import { formatMoney, formatShortDay, formatTime } from '@/lib/format'

export const FRIEND_DEFAULT = 50
export const FRIEND_MAX = 90
export const FEE_MAX = 30

/** Lo que se usa salvo que el organizador ponga otra cosa. */
export const LATE_DEFAULT = { until: '02:30', fee: 5000 }

/** «venta»: se compra en la web. «cortesia»: sin cargo, no aparece en la web. */
export type TicketKind = 'venta' | 'cortesia'

export type TicketState = { label: string; tone: '' | 'is-ok' | 'is-warn' | 'is-bad'; note?: string }

/** Los datos que se editan de un ticket, tal como los muestra el panel. */
export type TicketSeen = {
  kind: TicketKind
  name: string
  description: string
  price: number
  quantity: number | null
  salesStart: string
  salesEnd: string
  friendPercent: number | null
  /** Hasta qué hora vale el QR ("02:30"); null: toda la noche. */
  validUntil: string | null
  /** Lo que paga el que llega después. */
  lateFee: number | null
}

export type TicketView = TicketSeen & {
  id: string
  paused: boolean
  sold: number
  reserved: number
  /** Solo cortesías: los QR entregados. */
  issued: number
  friends: number
  /** El link secreto para comprar con el descuento de amigos. Null si no lo tiene activado. */
  friendLink: string | null
  state: TicketState
}

/**
 * Precio escrito a la argentina o "de máquina": "15.000" y "15000" son quince mil,
 * "15.000,50" y "15000.50" son quince mil con cincuenta. Vacío es 0 y lo que no se entiende, NaN.
 */
export function parsePrice(raw: string) {
  const value = raw.replace(/[\s$]/g, '')
  if (value === '') return 0
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(value)) return Number(value.replace(/\./g, '').replace(',', '.'))
  if (/^\d+(,\d{1,2})?$/.test(value)) return Number(value.replace(',', '.'))
  if (/^\d+(\.\d{1,2})?$/.test(value)) return Number(value)
  return Number.NaN
}

/** "5", "5,5" o "5 %" -> número; NaN si no se entiende. */
export function parsePercent(raw: string) {
  const value = raw.replace(/[\s%]/g, '')
  return /^\d{1,3}([.,]\d{1,2})?$/.test(value) ? Number(value.replace(',', '.')) : Number.NaN
}

/** Precio guardado tal como se escribe en el campo ("15.000"); vacío si no tiene. */
export function priceInput(price: number) {
  return price > 0 ? formatMoney(price).replace(/[^\d.,]/g, '') : ''
}

/** "02:30:00" -> "02:30" (así lo escribe el campo de la hora). */
export const hourInput = (time: string | null) => time?.slice(0, 5) ?? null

/** "02:30" -> "2:30". */
export const formatHour = (time: string) => time.replace(/^0(\d)/, '$1')

export const formatPercent = (percent: number) => String(percent).replace('.', ',')

/** "vie 9 ene, 20:00" */
export function at(iso: string) {
  const day = formatShortDay(iso)
  return `${day.charAt(0).toLowerCase()}${day.slice(1)}, ${formatTime(iso)}`
}

type StateInput = {
  price: number
  paused: boolean
  left: number | null
  onSale: boolean
  salesStart: string | null
  salesEnd: string | null
  eventStatus: 'borrador' | 'publicado' | 'cancelado'
  now: number
}

/** En qué está la venta de un ticket. `onSale` lo dice la base (event_sales_summary). */
export function ticketState({ price, paused, left, onSale, salesStart, salesEnd, eventStatus, now }: StateInput): TicketState {
  if (!(price > 0)) return { label: 'Sin precio', tone: 'is-warn' }
  if (eventStatus === 'cancelado') return { label: 'Fecha cancelada', tone: 'is-bad' }
  if (paused) return { label: 'Pausado', tone: 'is-warn' }
  if (left === 0) return { label: 'Agotado', tone: 'is-bad' }
  if (onSale) return { label: 'En venta', tone: 'is-ok', note: salesEnd ? `hasta el ${at(salesEnd)}` : undefined }
  if (salesEnd && Date.parse(salesEnd) <= now) return { label: 'Terminó', tone: '' }
  if (salesStart && Date.parse(salesStart) > now) return { label: `Empieza el ${at(salesStart)}`, tone: '' }
  if (eventStatus === 'borrador') return { label: 'Sale al publicar', tone: '' }
  return { label: 'Terminó', tone: '' }
}
