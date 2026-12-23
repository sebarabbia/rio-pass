'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { redirect } from 'next/navigation'
import { chars, HINT_MAX, readSectorNames, SECRET_EVENT_NAME } from '@/lib/event-defaults'
import { EVENTS_TAG, FLYERS_BUCKET } from '@/lib/events'
import { fromLocalInputs, fromNightInputs, slugify } from '@/lib/format'
import { requireOrganizer, syncSectors } from '@/lib/organizer'
import type { Database } from '@/lib/database.types'

type EventStatus = Database['public']['Enums']['event_status']
/** `field` es el id del campo a corregir (ver EventForm); `saved`, que se guardó una fecha que ya existía. */
export type EventFormState = { error?: string; field?: string; saved?: boolean }

const STATUSES: EventStatus[] = ['borrador', 'publicado', 'cancelado']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/
const UUID_RE = /^[0-9a-f-]{36}$/
// Los flyers se suben desde el navegador con nombre aleatorio (ver EventForm).
const FLYER_PATH_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/

/** El flyer original y el cuadrado van siempre juntos: los dos en la fecha o los dos en el secreto. */
type Flyers = { flyer_path: string | null; flyer_square_path: string | null }
const NO_FLYERS: Flyers = { flyer_path: null, flyer_square_path: null }
const flyerPaths = (flyers: Flyers | null | undefined) =>
  [flyers?.flyer_path, flyers?.flyer_square_path].filter((path): path is string => Boolean(path))

// Cada acción re-verifica el rol con requireOrganizer(): no alcanza con ocultar
// botones (y RLS es la última barrera).
export async function saveEvent(_prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const supabase = await requireOrganizer()

  const id = String(formData.get('id') ?? '') || null
  const name = String(formData.get('name') ?? '').trim().replace(/\s+/g, ' ')
  const date = String(formData.get('date') ?? '')
  const startTime = String(formData.get('startTime') ?? '')
  const endTime = String(formData.get('endTime') ?? '')
  const venue = String(formData.get('venue') ?? '').trim().replace(/\s+/g, ' ')
  const description = String(formData.get('description') ?? '').trim()
  // Los sectores solo vienen al crear (después se manejan en la pestaña Sectores).
  const sectors = id ? null : readSectorNames(formData.getAll('sector'))
  const quota = Number(formData.get('quota'))
  const capRaw = String(formData.get('cap') ?? '').trim()
  const cap = capRaw === '' ? null : Number(capRaw)
  const capacityRaw = String(formData.get('capacity') ?? '').trim()
  const capacity = capacityRaw === '' ? null : Number(capacityRaw)
  const seasonId = String(formData.get('seasonId') ?? '') || null
  const status = String(formData.get('status') ?? 'borrador') as EventStatus
  const newFlyers: Flyers = {
    flyer_path: String(formData.get('flyerPath') ?? '') || null,
    flyer_square_path: String(formData.get('flyerSquarePath') ?? '') || null,
  }
  const removeFlyer = formData.get('removeFlyer') === 'on'
  const removeFlyerSquare = formData.get('removeFlyerSquare') === 'on'
  const locked = formData.get('locked') === 'on'
  const hint = locked ? String(formData.get('hint') ?? '').trim().replace(/\s+/g, ' ') || null : null

  /** Qué está mal y en qué campo: el formulario lo marca y lleva el foco ahí. */
  const invalid = (): [message: string, field: string] | null => {
    if (chars(name) < 2 || chars(name) > 120) return ['El nombre tiene que tener entre 2 y 120 caracteres.', 'name']
    if (hint && chars(hint) > HINT_MAX) return [`La pista es demasiado larga (máximo ${HINT_MAX} caracteres).`, 'hint']
    if (!DATE_RE.test(date)) return ['Elegí la fecha.', 'date']
    if (!TIME_RE.test(startTime)) return ['Completá la hora de inicio.', 'startTime']
    if (endTime && !TIME_RE.test(endTime)) return ['La hora de cierre no es válida.', 'endTime']
    if (chars(venue) < 2 || chars(venue) > 120) return ['Completá el lugar del evento.', 'venue']
    if (chars(description) > 4000) return ['La descripción es demasiado larga (máximo 4000 caracteres).', 'description']
    if (sectors && 'error' in sectors) return [sectors.error, 'sector-otro']
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)) return ['La capacidad tiene que ser un número entero (o dejala vacía).', 'capacity']
    if (!Number.isInteger(quota) || quota < 0 || quota > 1000) return ['Los QR por RRPP tienen que ser un número entre 0 y 1000.', 'quota']
    if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 100000)) return ['El tope de QR sin cargo tiene que ser un número (o dejalo vacío para no tener tope).', 'cap']
    if (seasonId && !UUID_RE.test(seasonId)) return ['Temporada inválida.', 'seasonId']
    if (!STATUSES.includes(status)) return ['Estado inválido.', 'status']
    return null
  }

  if (!flyerPaths(newFlyers).every((path) => FLYER_PATH_RE.test(path))) return { error: 'El flyer no se subió correctamente. Probá de nuevo.' }
  // Los flyers nuevos ya están en Storage: si algo falla se borran (al reintentar se suben de nuevo).
  const failed = async (error: string, field?: string) => {
    const uploaded = flyerPaths(newFlyers)
    if (uploaded.length > 0) await supabase.storage.from(FLYERS_BUCKET).remove(uploaded)
    return { error, field }
  }
  const problem = invalid()
  if (problem) return failed(...problem)

  // `date` es la noche: si abre de madrugada, el inicio real es al día siguiente.
  const startsAt = fromNightInputs(date, startTime)
  let endsAt: string | null = null
  if (endTime) {
    endsAt = fromLocalInputs(date, endTime)
    // Las noches terminan después de medianoche: si cierra "antes" de abrir, es al día siguiente.
    if (endsAt <= startsAt) endsAt = new Date(new Date(endsAt).getTime() + 24 * 60 * 60 * 1000).toISOString()
  }

  const fields = {
    venue,
    starts_at: startsAt,
    ends_at: endsAt,
    status,
    season_id: seasonId,
    rrpp_invite_quota: quota,
    rrpp_total_cap: cap,
    capacity,
  }
  // Fecha secreta: lo público queda enmascarado (la base lo exige) y el nombre, la
  // descripción y los flyers reales van a event_secrets, que solo leen los organizadores.
  const publicFields = (flyers: Flyers) =>
    locked
      ? { ...fields, ...NO_FLYERS, name: SECRET_EVENT_NAME, description: '', is_locked: true, hint }
      : { ...fields, ...flyers, name, description, is_locked: false, hint: null }
  const saveSecret = (eventId: string, flyers: Flyers) =>
    supabase.from('event_secrets').upsert({ event_id: eventId, name, description, ...flyers })
  // El slug de una fecha secreta no puede delatar el nombre.
  const baseSlug = locked ? `fecha-${date}` : `${slugify(name) || 'evento'}-${date}`
  const withSuffix = () => `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`

  let eventId = id
  if (!eventId) {
    let result = await supabase.from('events').insert({ ...publicFields(newFlyers), slug: baseSlug }).select('id').single()
    if (result.error?.code === '23505') {
      // Ya existe un evento con el mismo slug (mismo nombre y fecha): se agrega un sufijo corto.
      result = await supabase.from('events').insert({ ...publicFields(newFlyers), slug: withSuffix() }).select('id').single()
    }
    let created = result.data
    if (created && locked && (await saveSecret(created.id, newFlyers)).error) {
      // Sin el nombre real guardado, la fecha secreta no sirve: se deshace.
      await supabase.from('events').delete().eq('id', created.id)
      created = null
    }
    if (!created) return failed('No se pudo crear el evento. Probá de nuevo.')
    eventId = created.id
  } else {
    const { data: current } = await supabase
      .from('events')
      .select('flyer_path, flyer_square_path, is_locked, secret:event_secrets(flyer_path, flyer_square_path)')
      .eq('id', eventId)
      .maybeSingle()
    if (!current) return failed('El evento ya no existe.')

    // Mientras está bloqueada, los flyers vigentes son los guardados aparte; si no, los públicos
    // (un secreto que hubiera quedado de antes no cuenta).
    const currentFlyers: Flyers = (current.is_locked ? current.secret : current) ?? NO_FLYERS
    const flyers: Flyers = {
      flyer_path: newFlyers.flyer_path ?? (removeFlyer ? null : currentFlyers.flyer_path),
      flyer_square_path: newFlyers.flyer_square_path ?? (removeFlyerSquare ? null : currentFlyers.flyer_square_path),
    }
    const notSaved = () => failed('No se pudieron guardar los cambios. Probá de nuevo.')

    if (locked && current.is_locked) {
      // Ya estaba bloqueada: primero la fecha (lo público sigue enmascarado) y después el
      // secreto. Si falla el secreto, queda el anterior entero, con sus flyers.
      const { error } = await supabase.from('events').update(publicFields(flyers)).eq('id', eventId)
      if (error || (await saveSecret(eventId, flyers)).error) return notSaved()
    } else if (locked) {
      // Se bloquea ahora: primero el secreto, así el nombre real no se pierde si falla
      // el enmascarado. Si falla, se borra ese secreto recién creado.
      if ((await saveSecret(eventId, flyers)).error) return notSaved()
      const update = { ...publicFields(flyers), slug: baseSlug }
      let { error } = await supabase.from('events').update(update).eq('id', eventId)
      if (error?.code === '23505') {
        ;({ error } = await supabase.from('events').update({ ...update, slug: withSuffix() }).eq('id', eventId))
      }
      if (error) {
        await supabase.from('event_secrets').delete().eq('event_id', eventId)
        return notSaved()
      }
    } else {
      const { error } = await supabase.from('events').update(publicFields(flyers)).eq('id', eventId)
      if (error) return notSaved()
      // Al destrabarla desde el formulario, lo que estaba guardado ya pasó a la fecha. Si el
      // borrado fallara, el secreto que queda no se usa (todo mira is_locked).
      if (current.secret) {
        const { error: secretError } = await supabase.from('event_secrets').delete().eq('event_id', eventId)
        if (secretError) console.error('saveEvent: no se pudo borrar el secreto', eventId, secretError)
      }
    }
    // Ya guardado: se borran de Storage los que se reemplazaron o se quitaron.
    const kept = flyerPaths(flyers)
    const stale = flyerPaths(currentFlyers).filter((path) => !kept.includes(path))
    if (stale.length > 0) await supabase.storage.from(FLYERS_BUCKET).remove(stale)
  }

  if (sectors && 'names' in sectors) await syncSectors(supabase, eventId, sectors.names)
  updateTag(EVENTS_TAG) // la web pública se actualiza al instante
  revalidatePath('/panel/eventos', 'layout') // la lista y el encabezado de la fecha
  if (id) return { saved: true } // al editar se queda donde está, con el aviso de guardado
  redirect(`/panel/eventos/${eventId}`)
}

export async function setEventStatus(formData: FormData) {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const status = String(formData.get('status') ?? '') as EventStatus
  if (!id || !STATUSES.includes(status)) return

  const { error } = await supabase.from('events').update({ status }).eq('id', id)
  if (error) throw new Error('No se pudo cambiar el estado del evento.')
  updateTag(EVENTS_TAG)
  revalidatePath('/panel/eventos', 'layout')
}

/** Revela una fecha secreta: el nombre, la descripción y los flyers guardados pasan a la web. */
export async function revealEvent(formData: FormData) {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Evento inválido.' }

  const { error } = await supabase.rpc('reveal_event', { _event_id: id })
  if (error) return { error: 'No se pudo revelar la fecha. Probá de nuevo.' }
  updateTag(EVENTS_TAG)
  revalidatePath('/panel/eventos', 'layout')
}

export async function deleteEvent(formData: FormData) {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!id) return

  // Con compras no se borra (se perderían las entradas y los pagos): se cancela o se pasa a borrador.
  const { count } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('event_id', id)
  if (count) redirect(`/panel/eventos/${id}/editar?error=ventas`)

  // Al borrarla, la base devuelve los puntos de las entradas canjeadas (trigger events_deleted_rewards).
  // Los flyers de una fecha secreta están en event_secrets (se borra en cascada con el evento).
  const { data: secret } = await supabase.from('event_secrets').select('flyer_path, flyer_square_path').eq('event_id', id).maybeSingle()
  const { data: deleted, error } = await supabase.from('events').delete().eq('id', id).select('flyer_path, flyer_square_path, season_id').maybeSingle()
  if (error) redirect(`/panel/eventos/${id}/editar?error=borrar`)
  const flyers = deleted ? [...flyerPaths(deleted), ...flyerPaths(secret)] : []
  if (flyers.length > 0) await supabase.storage.from(FLYERS_BUCKET).remove(flyers)
  updateTag(EVENTS_TAG)
  revalidatePath('/panel/eventos', 'layout')
  // Vuelve a la lista de la temporada de la fecha borrada.
  redirect(deleted ? `/panel/eventos?temporada=${deleted.season_id ?? 'sin'}` : '/panel/eventos')
}
