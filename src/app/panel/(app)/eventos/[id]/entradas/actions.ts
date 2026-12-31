'use server'

import { refresh, revalidatePath, updateTag } from 'next/cache'
import { chars, cleanSectorName, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { EVENTS_TAG } from '@/lib/events'
import { formatMoney, fromLocalDateTime, toLocalDateTime } from '@/lib/format'
import { requireOrganizer } from '@/lib/organizer'
import { at, FEE_MAX, formatHour, formatPercent, FRIEND_MAX, hourInput, parsePercent, parsePrice, type TicketKind, type TicketSeen } from './ticket-math'

type Supabase = Awaited<ReturnType<typeof requireOrganizer>>
/** `field` es el campo del formulario que hay que corregir (ver TicketForm). */
type Failure = { error: string; field?: string }
/** Otra persona cambió lo mismo mientras tanto: `now` es lo que hay ahora, que pasa a ser lo ya visto. */
type Clash = Failure & { now: Partial<TicketSeen> }
/** `live`: la web ya lo está vendiendo con lo que se acaba de guardar. */
type Saved = { error?: undefined; live: boolean }

const HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f-]{36}$/
const INVALID: Failure = { error: 'Datos inválidos. Recargá la página.' }
const GONE: Failure = { error: 'Ese ticket ya no existe. Recargá la página.' }
const NOT_SAVED: Failure = { error: 'No se pudo guardar. Probá de nuevo.' }

const LAST_COURTESY = 'Tiene que quedar al menos una cortesía: es la que reciben los invitados.'

const validIds = (...ids: unknown[]) => ids.every((id) => typeof id === 'string' && UUID_RE.test(id))

type TicketFields = {
  kind: TicketKind
  name: string
  description: string | null
  price: number
  quantity: number | null
  sales_start_at: string | null
  sales_end_at: string | null
  friend_percent: number | null
  valid_until: string | null
  late_fee: number | null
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

const cleanDescription = (raw: string) => raw.trim().replace(/\s+/g, ' ') || null

/** Todos los datos de un ticket, validados. */
function readTicket(formData: FormData): Failure | { fields: TicketFields } {
  const get = (key: string) => String(formData.get(key) ?? '').trim()
  const kind: TicketKind = get('kind') === 'cortesia' ? 'cortesia' : 'venta'
  const name = cleanSectorName(get('name'))
  const description = cleanDescription(get('description'))
  const price = parsePrice(get('price'))
  const quantity = get('quantity') === '' ? null : Number(get('quantity'))
  const salesStart = readMoment(get('salesStart'))
  const salesEnd = readMoment(get('salesEnd'))
  const friend = formData.get('friend') === 'on' ? parsePercent(get('friendPercent')) : null

  const allNight = formData.get('allNight') === 'on'
  const until = allNight ? null : get('validUntil')
  const lateFee = allNight ? null : parsePrice(get('lateFee'))

  if (chars(name) < 2 || chars(name) > SECTOR_NAME_MAX) return { error: `El nombre tiene que tener entre 2 y ${SECTOR_NAME_MAX} letras.`, field: 'name' }
  if (until !== null && !HOUR_RE.test(until)) return { error: 'Poné hasta qué hora vale el QR.', field: 'validUntil' }
  if (lateFee !== null) {
    const wrongFee = lateFee === 0 ? 'Poné de cuánto es la multa.' : priceProblem(lateFee)
    if (wrongFee) return { error: wrongFee, field: 'lateFee' }
  }
  const hours = { valid_until: until, late_fee: lateFee }
  if (description && chars(description) > SECTOR_DESCRIPTION_MAX) return { error: `La descripción puede tener hasta ${SECTOR_DESCRIPTION_MAX} caracteres.`, field: 'description' }
  if (kind === 'cortesia') {
    // No se vende: sin precio, cupo ni fechas de venta.
    return { fields: { kind, name, description, price: 0, quantity: null, sales_start_at: null, sales_end_at: null, friend_percent: null, ...hours } }
  }
  const wrongPrice = priceProblem(price)
  if (wrongPrice) return { error: wrongPrice, field: 'price' }
  if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0 || quantity > 100_000)) {
    return { error: 'La cantidad tiene que ser un número entero, o vacía para no tener tope.', field: 'quantity' }
  }
  if (salesStart === undefined) return { error: 'Revisá cuándo empieza la venta.', field: 'salesStart' }
  if (salesEnd === undefined) return { error: 'Revisá cuándo termina la venta.', field: 'salesEnd' }
  if (friend !== null && (!Number.isInteger(friend) || friend < 1 || friend > FRIEND_MAX)) {
    return { error: `El descuento del ticket amigo va de 1 a ${FRIEND_MAX}.`, field: 'friendPercent' }
  }

  return { fields: { kind, name, description, price, quantity, sales_start_at: salesStart, sales_end_at: salesEnd, friend_percent: friend, ...hours } }
}

function datesProblem({ sales_start_at: start, sales_end_at: end }: TicketFields): Failure | null {
  return start && end && end <= start ? { error: 'La venta tiene que terminar después de empezar.', field: 'salesEnd' } : null
}

/** Los nombres no se repiten en una fecha (sin importar mayúsculas), ni con los quitados. */
async function nameProblem(supabase: Supabase, eventId: string, name: string, exceptId?: string) {
  const { data, error } = await supabase.from('ticket_types').select('id, name, is_active').eq('event_id', eventId)
  if (error) return NOT_SAVED.error
  const same = data.find((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())
  if (!same) return null
  return same.is_active ? 'Ya hay un ticket con ese nombre en esta fecha.' : 'Ese ticket está en «Quitados»: volvé a ponerlo desde ahí.'
}

/** Al final de los de su tipo. */
async function nextSortOrder(supabase: Supabase, eventId: string, kind: TicketKind) {
  const { data } = await supabase
    .from('ticket_types')
    .select('sort_order')
    .eq('event_id', eventId)
    .eq('kind', kind)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.sort_order ?? -1) + 1
}

/** Cambiar el tipo de uno que ya se usó dejaría entradas compradas como cortesías, o al revés. */
async function kindProblem(supabase: Supabase, eventId: string, id: string, from: TicketKind): Promise<string | null> {
  const [tickets, items, courtesies] = await Promise.all([
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('ticket_type_id', id),
    supabase.from('order_items').select('id', { count: 'exact', head: true }).eq('ticket_type_id', id),
    supabase.from('ticket_types').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('kind', 'cortesia').eq('is_active', true),
  ])
  if (tickets.error || items.error || courtesies.error) return NOT_SAVED.error
  if (tickets.count || items.count) return 'Ya tiene QR entregados o vendidos: no se le puede cambiar el tipo. Creá otro ticket.'
  if (from === 'cortesia' && (courtesies.count ?? 0) <= 1) return LAST_COURTESY
  return null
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

/** Dice qué hay ahora y cómo seguir. */
const clashText = (now: string[]) => `Esto cambió recién: ${now.join(', ')}. Si guardás de nuevo, queda lo tuyo.`

/** Cada dato de un ticket: su campo del formulario y cómo se cuenta lo que tiene. */
const FIELDS: { [K in keyof TicketFields]: { seen: keyof TicketSeen; input: string; show: (value: TicketFields[K]) => string } } = {
  kind: { seen: 'kind', input: 'kind', show: (v) => (v === 'venta' ? 'tipo venta' : 'tipo cortesía') },
  name: { seen: 'name', input: 'name', show: (v) => `nombre «${v}»` },
  description: { seen: 'description', input: 'description', show: (v) => (v ? `descripción «${v}»` : 'sin descripción') },
  price: { seen: 'price', input: 'price', show: (v) => (v > 0 ? `precio ${formatMoney(v)}` : 'sin precio') },
  quantity: { seen: 'quantity', input: 'quantity', show: (v) => (v === null ? 'cantidad sin tope' : `cantidad ${v}`) },
  sales_start_at: { seen: 'salesStart', input: 'salesStart', show: (v) => (v ? `empieza el ${at(v)}` : 'sin fecha de inicio') },
  sales_end_at: { seen: 'salesEnd', input: 'salesEnd', show: (v) => (v ? `termina el ${at(v)}` : 'sin fecha de fin') },
  friend_percent: { seen: 'friendPercent', input: 'friendPercent', show: (v) => (v === null ? 'sin ticket amigo' : `ticket amigo ${v} %`) },
  valid_until: { seen: 'validUntil', input: 'validUntil', show: (v) => (v === null ? 'vale toda la noche' : `vale hasta las ${formatHour(v)}`) },
  late_fee: { seen: 'lateFee', input: 'lateFee', show: (v) => (v === null ? 'sin multa' : `multa ${formatMoney(v)}`) },
}
const KEYS = Object.keys(FIELDS) as (keyof TicketFields)[]

/** Lo que mostraba el panel, en los mismos términos que lo que se guarda, para poder compararlos. */
function fromSeen(seen: TicketSeen): TicketFields {
  return {
    kind: seen.kind === 'cortesia' ? 'cortesia' : 'venta',
    name: cleanSectorName(String(seen.name)),
    description: cleanDescription(String(seen.description)),
    price: Number(seen.price),
    quantity: seen.quantity,
    sales_start_at: readMoment(String(seen.salesStart)) ?? null,
    sales_end_at: readMoment(String(seen.salesEnd)) ?? null,
    friend_percent: seen.friendPercent,
    valid_until: seen.validUntil,
    late_fee: seen.lateFee,
  }
}

/**
 * Guarda solo lo que la persona cambió: `seen` es lo que tenía a la vista. Si justo eso lo cambió otra
 * persona (u otra pestaña) mientras tanto, no se pisa: se avisa qué hay ahora, y guardar de nuevo lo confirma.
 */
async function saveChanges(supabase: Supabase, eventId: string, id: string, seen: Partial<TicketSeen>, wanted: Partial<TicketFields>): Promise<Failure | Clash | Saved> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error } = await supabase
      .from('ticket_types')
      .select('kind, name, description, price, quantity, sales_start_at, sales_end_at, valid_until, late_fee, updated_at, friend_links(percent)')
      .eq('id', id)
      .eq('event_id', eventId)
      .maybeSingle()
    if (error) return NOT_SAVED
    if (!row) return GONE
    const nowSeen: TicketSeen = {
      kind: row.kind,
      name: row.name,
      description: row.description ?? '',
      price: Number(row.price),
      quantity: row.quantity,
      salesStart: toLocalDateTime(row.sales_start_at),
      salesEnd: toLocalDateTime(row.sales_end_at),
      friendPercent: row.friend_links?.percent ?? null,
      validUntil: hourInput(row.valid_until),
      lateFee: row.late_fee === null ? null : Number(row.late_fee),
    }
    const now = fromSeen(nowSeen)
    const before = fromSeen({ ...nowSeen, ...seen })
    const changed = KEYS.filter((key) => key in wanted && wanted[key] !== before[key])

    const clash = changed.filter((key) => now[key] !== before[key] && now[key] !== wanted[key])
    if (clash.length > 0) {
      refresh()
      const show = <K extends keyof TicketFields>(key: K) => FIELDS[key].show(now[key])
      return {
        error: clashText(clash.map(show)),
        field: FIELDS[clash[0]].input,
        now: Object.fromEntries(clash.map((key) => [FIELDS[key].seen, nowSeen[FIELDS[key].seen]])),
      }
    }

    const fields: Partial<TicketFields> = Object.fromEntries(changed.map((key) => [key, wanted[key]]))
    if ('sales_start_at' in fields || 'sales_end_at' in fields) {
      const wrong = datesProblem({ ...now, ...fields })
      if (wrong) return wrong
    }
    if (fields.kind) {
      const wrong = await kindProblem(supabase, eventId, id, now.kind)
      if (wrong) return { error: wrong, field: 'kind' }
      // Pasa a la otra lista, al final.
      Object.assign(fields, { sort_order: await nextSortOrder(supabase, eventId, fields.kind), sale_paused: false })
    }
    if (changed.length > 0) {
      // Solo si nadie tocó el ticket desde que se leyó; si no, se vuelve a mirar.
      const saved = await supabase.from('ticket_types').update(fields).eq('id', id).eq('event_id', eventId).eq('updated_at', row.updated_at).select('id')
      if (saved.error) return NOT_SAVED
      if (saved.data.length === 0) continue
    }
    revalidate(eventId)
    return { live: await isLive(supabase, eventId, id) }
  }
  return NOT_SAVED
}

/** Cambia lo que se le pase a un ticket y avisa si ya se ve en la web. */
async function patchTicket(supabase: Supabase, eventId: string, id: string, fields: { sale_paused: boolean }): Promise<Failure | Saved> {
  const { data, error } = await supabase.from('ticket_types').update(fields).eq('id', id).eq('event_id', eventId).select('id')
  if (error) return NOT_SAVED
  if (data.length === 0) return GONE
  revalidate(eventId)
  return { live: await isLive(supabase, eventId, id) }
}

/** Solo el precio, desde la lista. `seen` es el que se veía al tocarlo. */
export async function savePrice(eventId: string, id: string, raw: string, seen: number): Promise<Failure | Clash | Saved> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID
  const price = parsePrice(String(raw))
  const problem = price === 0 ? 'Escribí el precio.' : priceProblem(price)
  if (problem) return { error: problem }
  return saveChanges(supabase, eventId, id, { price: seen }, { price })
}

/** Crea un ticket (sin `id`, al final de la lista) o guarda lo que cambió de uno (`seen`: como estaba al abrirlo). */
export async function saveTicket(formData: FormData, seen: TicketSeen | null): Promise<Failure | Clash | Saved> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  if (!validIds(eventId) || (id && (!validIds(id) || !seen))) return INVALID

  const read = readTicket(formData)
  if ('error' in read) return read
  if (!seen || read.fields.name !== cleanSectorName(String(seen.name))) {
    const taken = await nameProblem(supabase, eventId, read.fields.name, id || undefined)
    if (taken) return { error: taken, field: 'name' }
  }
  if (id && seen) return saveChanges(supabase, eventId, id, seen, read.fields)
  const wrong = datesProblem(read.fields)
  if (wrong) return wrong

  const { data, error } = await supabase
    .from('ticket_types')
    .insert({ ...read.fields, event_id: eventId, sort_order: await nextSortOrder(supabase, eventId, read.fields.kind) })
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

/** Cambia el link de ticket amigo: el que se compartió antes deja de andar. */
export async function resetFriendLink(eventId: string, id: string): Promise<Failure | void> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID
  const { data, error } = await supabase.rpc('reset_friend_link', { _ticket_type_id: id })
  if (error) return NOT_SAVED
  if (!data) return GONE
  revalidatePath(`/panel/eventos/${eventId}/entradas`)
}

/**
 * Quita un ticket. Con ventas o QR entregados no se borra (los QR lo nombran): queda
 * desactivado. Siempre queda al menos una cortesía: los QR de los RRPP la necesitan.
 */
export async function removeTicket(eventId: string, id: string): Promise<Failure | { error?: undefined; deleted: boolean }> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID

  const { data: active, error: listError } = await supabase.from('ticket_types').select('id, kind').eq('event_id', eventId).eq('is_active', true)
  if (listError) return NOT_SAVED
  const ticket = active.find((t) => t.id === id)
  if (!ticket) return GONE
  if (ticket.kind === 'cortesia' && active.filter((t) => t.kind === 'cortesia').length <= 1) return { error: LAST_COURTESY }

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
  const { data: ticket } = await supabase.from('ticket_types').select('kind').eq('id', id).eq('event_id', eventId).maybeSingle()
  if (!ticket) return GONE
  const { error } = await supabase
    .from('ticket_types')
    .update({ is_active: true, sort_order: await nextSortOrder(supabase, eventId, ticket.kind) })
    .eq('id', id)
    .eq('event_id', eventId)
  if (error) return NOT_SAVED
  revalidate(eventId)
}

/** Sube o baja un ticket un lugar entre los de su tipo (es el orden de la web y el de las cortesías). */
export async function moveTicket(eventId: string, id: string, direction: 'up' | 'down'): Promise<Failure | void> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId, id)) return INVALID

  const { data } = await supabase
    .from('ticket_types')
    .select('id, sort_order, kind')
    .eq('event_id', eventId)
    .eq('is_active', true)
    .order('sort_order')
    .order('name')
  const kind = data?.find((t) => t.id === id)?.kind
  const list = (data ?? []).filter((t) => t.kind === kind)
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

/** Cargo por servicio de la fecha: se suma a todas sus entradas. `seen` es el que se veía al tocarlo. */
export async function saveFee(eventId: string, raw: string, seen: number): Promise<(Failure & { now?: number }) | void> {
  const supabase = await requireOrganizer()
  if (!validIds(eventId)) return INVALID
  const percent = parsePercent(String(raw))
  if (!(percent >= 0 && percent <= FEE_MAX)) return { error: `El cargo va de 0 a ${FEE_MAX} %.` }
  const { data: event } = await supabase.from('events').select('service_fee_percent').eq('id', eventId).maybeSingle()
  if (!event) return NOT_SAVED
  const now = Number(event.service_fee_percent)
  if (now !== seen && now !== percent) {
    refresh()
    return { error: clashText([`cargo ${formatPercent(now)} %`]), now }
  }
  const { data, error } = await supabase
    .from('events')
    .update({ service_fee_percent: percent })
    .eq('id', eventId)
    .eq('service_fee_percent', now)
    .select('id')
  if (error || data.length === 0) return NOT_SAVED
  revalidate(eventId)
}
