'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { chars, cleanSectorName, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { EVENTS_TAG } from '@/lib/events'
import { fromLocalDateTime } from '@/lib/format'
import { requireOrganizer } from '@/lib/organizer'

type Supabase = Awaited<ReturnType<typeof requireOrganizer>>
/** `field` es el campo del formulario que hay que corregir (ver SectorForm). */
type Result = { error?: string; field?: string } | void

const UUID_RE = /^[0-9a-f-]{36}$/

/**
 * Precio escrito a la argentina o "de máquina": "5.000" y "5000" son cinco mil,
 * "5.000,50" y "5000.50" son cinco mil con cincuenta. Devuelve NaN si no se entiende.
 */
function parsePrice(raw: string) {
  const value = raw.replace(/[\s$]/g, '')
  if (value === '') return 0
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(value)) return Number(value.replace(/\./g, '').replace(',', '.'))
  if (/^\d+(,\d{1,2})?$/.test(value)) return Number(value.replace(',', '.'))
  if (/^\d+(\.\d{1,2})?$/.test(value)) return Number(value)
  return Number.NaN
}

type SectorFields = {
  name: string
  description: string | null
  price: number
  quantity: number | null
  sales_start_at: string | null
  sales_end_at: string | null
}

/** Nombre, descripción, precio, cupo online y ventana de venta de un sector, validados. */
function readSector(formData: FormData): { error: string; field: string } | { fields: SectorFields } {
  const name = cleanSectorName(String(formData.get('name') ?? ''))
  const description = String(formData.get('description') ?? '').trim().replace(/\s+/g, ' ') || null
  const price = parsePrice(String(formData.get('price') ?? ''))
  const quantityRaw = String(formData.get('quantity') ?? '').trim()
  const quantity = quantityRaw === '' ? null : Number(quantityRaw)
  const startsRaw = String(formData.get('salesStart') ?? '')
  const endsRaw = String(formData.get('salesEnd') ?? '')
  const salesStart = startsRaw ? fromLocalDateTime(startsRaw) : null
  const salesEnd = endsRaw ? fromLocalDateTime(endsRaw) : null

  if (chars(name) < 2 || chars(name) > SECTOR_NAME_MAX) return { error: `El nombre del sector tiene que tener entre 2 y ${SECTOR_NAME_MAX} letras.`, field: 'name' }
  if (description && chars(description) > SECTOR_DESCRIPTION_MAX) return { error: `La descripción puede tener hasta ${SECTOR_DESCRIPTION_MAX} caracteres.`, field: 'description' }
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return { error: 'No se entiende el precio. Escribilo así: 5000 o 5.000.', field: 'price' }
  if (price > 0 && price < 100) return { error: `¿Seguro que la entrada vale $ ${price}? Si son miles, escribilo completo: ${price}000.`, field: 'price' }
  if (quantity !== null && (!Number.isInteger(quantity) || quantity < 0 || quantity > 100_000)) {
    return { error: 'El cupo tiene que ser un número entero (o vacío para no tener tope).', field: 'quantity' }
  }
  if ((startsRaw && !salesStart) || (endsRaw && !salesEnd)) return { error: 'Revisá las fechas de la venta.', field: startsRaw && !salesStart ? 'salesStart' : 'salesEnd' }
  if (salesStart && salesEnd && salesEnd <= salesStart) return { error: 'El fin de la venta tiene que ser después del inicio.', field: 'salesEnd' }

  return { fields: { name, description, price, quantity, sales_start_at: salesStart, sales_end_at: salesEnd } }
}

/** Los nombres no se repiten en una fecha (sin importar mayúsculas), ni con los desactivados. */
async function nameError(supabase: Supabase, eventId: string, name: string, exceptId?: string) {
  const { data } = await supabase.from('ticket_types').select('id, name, is_active').eq('event_id', eventId)
  const same = (data ?? []).find((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())
  if (!same) return null
  return same.is_active
    ? 'Ya hay un sector con ese nombre en esta fecha.'
    : 'Ya hay un sector desactivado con ese nombre: reactivalo desde la lista de desactivados.'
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

async function activeCount(supabase: Supabase, eventId: string) {
  const { count } = await supabase
    .from('ticket_types')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
    .eq('is_active', true)
  return count ?? 0
}

// Precio, cupo y ventana se ven en la web (BuyBox) y los sectores en las cortesías.
function revalidate(eventId: string) {
  revalidatePath(`/panel/eventos/${eventId}/entradas`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}/cortesias`)
  revalidatePath(`/rrpp/${eventId}`)
  updateTag(EVENTS_TAG)
}

/** Nombre, descripción, precio, cupo online y ventana de venta de un sector. */
export async function updateTicketType(formData: FormData): Promise<Result> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(id) || !UUID_RE.test(eventId)) return { error: 'Datos inválidos. Recargá la página.' }

  const read = readSector(formData)
  if ('error' in read) return read
  const taken = await nameError(supabase, eventId, read.fields.name, id)
  if (taken) return { error: taken, field: 'name' }

  const { error } = await supabase.from('ticket_types').update(read.fields).eq('id', id).eq('event_id', eventId)
  if (error) return { error: 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}

/** Sector nuevo: queda activo y al final de la lista. */
export async function createTicketType(formData: FormData): Promise<Result> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(eventId)) return { error: 'Datos inválidos. Recargá la página.' }

  const read = readSector(formData)
  if ('error' in read) return read
  const taken = await nameError(supabase, eventId, read.fields.name)
  if (taken) return { error: taken, field: 'name' }

  const sortOrder = await nextSortOrder(supabase, eventId)
  const { error } = await supabase.from('ticket_types').insert({ ...read.fields, event_id: eventId, sort_order: sortOrder })
  if (error) return { error: 'No se pudo crear el sector. Probá de nuevo.' }
  revalidate(eventId)
}

/**
 * Activa o desactiva un sector. Nunca se borra: puede haber QR emitidos que lo
 * nombran. Siempre queda al menos uno activo.
 */
export async function setTicketTypeActive(formData: FormData): Promise<Result> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const active = formData.get('active') === '1'
  if (!UUID_RE.test(id) || !UUID_RE.test(eventId)) return { error: 'Datos inválidos. Recargá la página.' }

  if (!active && (await activeCount(supabase, eventId)) <= 1) return { error: 'Tiene que quedar al menos un sector activo.' }

  // El que vuelve va al final de la lista.
  const update = active ? { is_active: true, sort_order: await nextSortOrder(supabase, eventId) } : { is_active: false }
  const { error } = await supabase.from('ticket_types').update(update).eq('id', id).eq('event_id', eventId)
  if (error) return { error: 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}

/** Sube o baja un sector un lugar (el orden es el de la web y el de las cortesías). */
export async function moveTicketType(formData: FormData): Promise<Result> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const step = formData.get('direction') === 'up' ? -1 : 1
  if (!UUID_RE.test(id) || !UUID_RE.test(eventId)) return { error: 'Datos inválidos. Recargá la página.' }

  const { data } = await supabase
    .from('ticket_types')
    .select('id, sort_order')
    .eq('event_id', eventId)
    .eq('is_active', true)
    .order('sort_order')
    .order('name')
  const list = data ?? []
  const from = list.findIndex((t) => t.id === id)
  const to = from + step
  if (from < 0 || to < 0 || to >= list.length) return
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
