'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { chars, cleanSectorName, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { EVENTS_TAG } from '@/lib/events'
import { formatMoney, fromLocalDateTime } from '@/lib/format'
import { requireOrganizer } from '@/lib/organizer'
import { FEE_MAX, FRIEND_MAX, parsePercent, parsePrice } from './ticket-math'

type Supabase = Awaited<ReturnType<typeof requireOrganizer>>
/** `field` es el campo del formulario que hay que corregir (ver TicketForm). */
type Failure = { error: string; field?: string }
/** `live`: la web ya lo está vendiendo con lo que se acaba de guardar. */
type Saved = { error?: undefined; live: boolean }

const UUID_RE = /^[0-9a-f-]{36}$/
const INVALID: Failure = { error: 'Datos inválidos. Recargá la página.' }
const GONE: Failure = { error: 'Ese ticket ya no existe. Recargá la página.' }
const NOT_SAVED: Failure = { error: 'No se pudo guardar. Probá de nuevo.' }

const validIds = (...ids: unknown[]) => ids.every((id) => typeof id === 'string' && UUID_RE.test(id))

type TicketFields = {
  name: string
  description: string | null
  price: number
  quantity: number | null
  sales_start_at: string | null
  sales_end_at: string | null
  friend_percent: number | null
}

/** Qué tiene de malo un precio, o null si está bien. */
function priceProblem(price: number) {
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return 'No se entiende el precio. Escribilo así: 15.000.'
  if (price > 0 && price < 100) return `¿${formatMoney(price)}? Escribilo completo: 15.000.`
  return null
}

/** Fecha y hora de un campo: null si está vacío, undefined si no es una fecha. */
function readMoment(raw: string) {
  if (!raw) return null
  try {
    return fromLocalDateTime(raw) ?? undefined
  } catch {
    return undefined
  }
}

/** Todos los datos de un ticket, validados. */
function readTicket(formData: FormData): Failure | { fields: TicketFields } {
  const get = (key: string) => String(formData.get(key) ?? '').trim()
  const name = cleanSectorName(get('name'))
  const description = get('description').replace(/\s+/g, ' ') || null
  const price = parsePrice(get('price'))
  const quantity = get('quantity') === '' ? null : Number(get('quantity'))
  const salesStart = readMoment(get('salesStart'))
  const salesEnd = readMoment(get('salesEnd'))
  const friend = formData.get('friend') === 'on' ? parsePercent(get('friendPercent')) : null

  if (chars(name) < 2 || chars(name) > SECTOR_NAME_MAX) return { error: `El nombre tiene que tener entre 2 y ${SECTOR_NAME_MAX} letras.`, field: 'name' }
  const wrongPrice = priceProblem(price)
  if (wrongPrice) return { error: wrongPrice, field: 'price' }
  if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0 || quantity > 100_000)) {
    return { error: 'La cantidad tiene que ser un número entero, o vacía para no tener tope.', field: 'quantity' }
  }
  if (description && chars(description) > SECTOR_DESCRIPTION_MAX) return { error: `La descripción puede tener hasta ${SECTOR_DESCRIPTION_MAX} caracteres.`, field: 'description' }
  if (salesStart === undefined) return { error: 'Revisá cuándo empieza la venta.', field: 'salesStart' }
  if (salesEnd === undefined) return { error: 'Revisá cuándo termina la venta.', field: 'salesEnd' }
  if (salesStart && salesEnd && salesEnd <= salesStart) return { error: 'La venta tiene que terminar después de empezar.', field: 'salesEnd' }
  if (friend !== null && (!Number.isInteger(friend) || friend < 1 || friend > FRIEND_MAX)) {
    return { error: `El descuento del ticket amigo va de 1 a ${FRIEND_MAX}.`, field: 'friendPercent' }
  }

  return { fields: { name, description, price, quantity, sales_start_at: salesStart, sales_end_at: salesEnd, friend_percent: friend } }
}

/** Los nombres no se repiten en una fecha (sin importar mayúsculas), ni con los quitados. */
async function nameProblem(supabase: Supabase, eventId: string, name: string, exceptId?: string) {
  const { data, error } = await supabase.from('ticket_types').select('id, name, is_active').eq('event_id', eventId)
  if (error) return NOT_SAVED.error
  const same = data.find((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())
  if (!same) return null
  return same.is_active ? 'Ya hay un ticket con ese nombre en esta fecha.' : 'Ese ticket está en «Quitados»: volvé a ponerlo desde ahí.'
}

async function nextSortOrder(supabase: Supabase, eventId: string) {
  const { data } = await supabase
    .from('ticket_types')
    .select('sort_order')
    .eq('event_id', eventId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.sort_order ?? -1) + 1
}

/** Actualiza la web y todas las pantallas que muestran los tickets. */
function revalidate(eventId: string) {
  updateTag(EVENTS_TAG)
  revalidatePath('/eventos/[slug]', 'page')
  revalidatePath(`/panel/eventos/${eventId}`, 'layout')
  revalidatePath(`/rrpp/${eventId}`)
}

/** Le pregunta a la misma función que usa la web si ese ticket ya se está vendiendo. */
async function isLive(supabase: Supabase, eventId: string, ticketId: string) {
  const { data } = await supabase.rpc('event_ticket_offer', { _event_id: eventId })
  const row = data?.find((o) => o.ticket_type_id === ticketId)
  return Boolean(row?.on_sale && row.available !== 0)
}

/** Cambia lo que se le pase a un ticket y avisa si ya se ve en la web. */
async function patchTicket(supabase: Supabase, eventId: string, id: string, fields: Partial<TicketFields> & { sale_paused?: boolean }): Promise<Failure | Saved> {
  const { data, error } = await supabase.from('ticket_types').update(fields).eq('id', id).eq('event_id', eventId).select('id')
  if (error) return NOT_SAVED
  if (data.length === 0) return GONE
  revalidate(eventId)
  return { live: await isLive(supabase, eventId, id) }
}

/** Solo el precio, desde la lista. */
export async function savePrice(eventId: string, id: string, raw: string): Promise<Failure | Saved> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID
  const price = parsePrice(String(raw))
  const problem = price === 0 ? 'Escribí el precio.' : priceProblem(price)
  if (problem) return { error: problem }
  return patchTicket(supabase, eventId, id, { price })
}

/** Crea un ticket (sin `id`, al final de la lista) o guarda todos sus datos. */
export async function saveTicket(formData: FormData): Promise<Failure | Saved> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  if (!validIds(eventId) || (id && !validIds(id))) return INVALID

  const read = readTicket(formData)
  if ('error' in read) return read
  const taken = await nameProblem(supabase, eventId, read.fields.name, id || undefined)
  if (taken) return { error: taken, field: 'name' }
  if (id) return patchTicket(supabase, eventId, id, read.fields)

  const { data, error } = await supabase
    .from('ticket_types')
    .insert({ ...read.fields, event_id: eventId, sort_order: await nextSortOrder(supabase, eventId) })
    .select('id')
    .single()
  if (error) return NOT_SAVED
  revalidate(eventId)
  return { live: await isLive(supabase, eventId, data.id) }
}

/** Pausa o reanuda la venta sin tocar el precio. */
export async function setPaused(eventId: string, id: string, paused: boolean): Promise<Failure | Saved> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID
  return patchTicket(supabase, eventId, id, { sale_paused: paused === true })
}

/**
 * Quita un ticket. Con ventas o QR entregados no se borra (los QR lo nombran): queda
 * desactivado. Siempre queda al menos uno, que las cortesías lo necesitan.
 */
export async function removeTicket(eventId: string, id: string): Promise<Failure | { error?: undefined; deleted: boolean }> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID

  const { data: active, error: listError } = await supabase.from('ticket_types').select('id').eq('event_id', eventId).eq('is_active', true)
  if (listError) return NOT_SAVED
  if (!active.some((t) => t.id === id)) return GONE
  if (active.length <= 1) return { error: 'Tiene que quedar al menos un ticket.' }

  // Primero se saca de la venta: así nadie lo compra mientras se mira si tuvo movimiento.
  const { error } = await supabase.from('ticket_types').update({ is_active: false }).eq('id', id).eq('event_id', eventId)
  if (error) return NOT_SAVED

  const [tickets, items] = await Promise.all([
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('ticket_type_id', id),
    supabase.from('order_items').select('id', { count: 'exact', head: true }).eq('ticket_type_id', id),
  ])
  let deleted = false
  // Solo con los dos conteos en cero de verdad (si una consulta falla, count es null).
  if (!tickets.error && !items.error && tickets.count === 0 && items.count === 0) {
    const gone = await supabase.from('ticket_types').delete().eq('id', id).eq('event_id', eventId).select('id')
    deleted = !gone.error && gone.data.length > 0
  }
  revalidate(eventId)
  return { deleted }
}

/** Vuelve a poner uno quitado, al final de la lista. */
export async function restoreTicket(formData: FormData): Promise<Failure | void> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  if (!validIds(eventId, id)) return INVALID
  const { error } = await supabase
    .from('ticket_types')
    .update({ is_active: true, sort_order: await nextSortOrder(supabase, eventId) })
    .eq('id', id)
    .eq('event_id', eventId)
  if (error) return NOT_SAVED
  revalidate(eventId)
}

/** Sube o baja un ticket un lugar (es el orden de la web y el de las cortesías). */
export async function moveTicket(eventId: string, id: string, direction: 'up' | 'down'): Promise<Failure | void> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID

  const { data } = await supabase
    .from('ticket_types')
    .select('id, sort_order')
    .eq('event_id', eventId)
    .eq('is_active', true)
    .order('sort_order')
    .order('name')
  const list = data ?? []
  const from = list.findIndex((t) => t.id === id)
  const to = from + (direction === 'up' ? -1 : 1)
  if (from < 0) return GONE
  if (to < 0 || to >= list.length) return
  const ordered = [...list]
  ;[ordered[from], ordered[to]] = [ordered[to], ordered[from]]

  // Se renumera todo (0, 1, 2…) para que no queden empates.
  const results = await Promise.all(
    ordered
      .map((t, index) => ({ t, index }))
      .filter(({ t, index }) => t.sort_order !== index)
      .map(({ t, index }) => supabase.from('ticket_types').update({ sort_order: index }).eq('id', t.id).eq('event_id', eventId)),
  )
  if (results.some((r) => r.error)) return { error: 'No se pudo cambiar el orden. Probá de nuevo.' }
  revalidate(eventId)
}

/** Cargo por servicio de la fecha: se suma a todas sus entradas. */
export async function saveFee(eventId: string, raw: string): Promise<Failure | void> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId)) return INVALID
  const percent = parsePercent(String(raw))
  if (!(percent >= 0 && percent <= FEE_MAX)) return { error: `El cargo va de 0 a ${FEE_MAX} %.` }
  const { data, error } = await supabase.from('events').update({ service_fee_percent: percent }).eq('id', eventId).select('id')
  if (error || data.length === 0) return NOT_SAVED
  revalidate(eventId)
}
