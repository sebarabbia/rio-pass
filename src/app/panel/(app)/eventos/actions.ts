'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { redirect } from 'next/navigation'
import { HINT_MAX, parseSectors, SECRET_EVENT_NAME } from '@/lib/event-defaults'
import { EVENTS_TAG, FLYERS_BUCKET } from '@/lib/events'
import { fromLocalInputs, slugify } from '@/lib/format'
import { requireOrganizer, syncSectors } from '@/lib/organizer'
import type { Database } from '@/lib/database.types'

type EventStatus = Database['public']['Enums']['event_status']
export type EventFormState = { error?: string }

const STATUSES: EventStatus[] = ['borrador', 'publicado', 'cancelado']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/
const UUID_RE = /^[0-9a-f-]{36}$/
// Los flyers se suben desde el navegador con nombre aleatorio (ver EventForm).
const FLYER_PATH_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/

/** Largo como lo cuenta Postgres (char_length): un emoji vale 1, no 2 como en .length. */
const chars = (text: string) => [...text].length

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
  // Los sectores solo vienen al crear (después se manejan en la pestaña Entradas).
  const sectors = !id && formData.has('sectors') ? parseSectors(String(formData.get('sectors') ?? '')) : null
  const quota = Number(formData.get('quota'))
  const points = Number(formData.get('points'))
  const capRaw = String(formData.get('cap') ?? '').trim()
  const cap = capRaw === '' ? null : Number(capRaw)
  const capacityRaw = String(formData.get('capacity') ?? '').trim()
  const capacity = capacityRaw === '' ? null : Number(capacityRaw)
  const seasonId = String(formData.get('seasonId') ?? '') || null
  const status = String(formData.get('status') ?? 'borrador') as EventStatus
  const newFlyer = String(formData.get('flyerPath') ?? '') || null
  const removeFlyer = formData.get('removeFlyer') === 'on'
  const locked = formData.get('locked') === 'on'
  const hint = locked ? String(formData.get('hint') ?? '').trim().replace(/\s+/g, ' ') || null : null

  if (chars(name) < 2 || chars(name) > 120) return { error: 'El nombre tiene que tener entre 2 y 120 caracteres.' }
  if (!DATE_RE.test(date) || !TIME_RE.test(startTime)) return { error: 'Completá la fecha y la hora de inicio.' }
  if (endTime && !TIME_RE.test(endTime)) return { error: 'La hora de cierre no es válida.' }
  if (chars(venue) < 2 || chars(venue) > 120) return { error: 'Completá el lugar del evento.' }
  if (chars(description) > 4000) return { error: 'La descripción es demasiado larga (máximo 4000 caracteres).' }
  if (!Number.isInteger(quota) || quota < 0 || quota > 1000) return { error: 'Los QR por RRPP tienen que ser un número entre 0 y 1000.' }
  if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 100000)) return { error: 'El tope total tiene que ser un número (o dejalo vacío para no tener tope).' }
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)) return { error: 'La capacidad tiene que ser un número entero (o dejala vacía).' }
  if (!Number.isInteger(points) || points < 0 || points > 1000) return { error: 'Los puntos por venir tienen que ser un número entre 0 y 1000.' }
  if (seasonId && !UUID_RE.test(seasonId)) return { error: 'Temporada inválida.' }
  if (!STATUSES.includes(status)) return { error: 'Estado inválido.' }
  if (newFlyer && !FLYER_PATH_RE.test(newFlyer)) return { error: 'El flyer no se subió correctamente. Probá de nuevo.' }
  if (hint && chars(hint) > HINT_MAX) return { error: `La pista es demasiado larga (máximo ${HINT_MAX} caracteres).` }

  const startsAt = fromLocalInputs(date, startTime)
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
    attendance_points: points,
    rrpp_total_cap: cap,
    capacity,
  }
  // Fecha secreta: lo público queda enmascarado (la base lo exige) y el nombre, la
  // descripción y el flyer reales van a event_secrets, que solo leen los organizadores.
  const publicFields = (flyerPath: string | null) =>
    locked
      ? { ...fields, name: SECRET_EVENT_NAME, description: '', flyer_path: null, is_locked: true, hint }
      : { ...fields, name, description, flyer_path: flyerPath, is_locked: false, hint: null }
  const saveSecret = (eventId: string, flyerPath: string | null) =>
    supabase.from('event_secrets').upsert({ event_id: eventId, name, description, flyer_path: flyerPath })
  // El slug de una fecha secreta no puede delatar el nombre.
  const baseSlug = locked ? `fecha-${date}` : `${slugify(name) || 'evento'}-${date}`
  const withSuffix = () => `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`

  let eventId = id
  if (!eventId) {
    let result = await supabase.from('events').insert({ ...publicFields(newFlyer), slug: baseSlug }).select('id').single()
    if (result.error?.code === '23505') {
      // Ya existe un evento con el mismo slug (mismo nombre y fecha): se agrega un sufijo corto.
      result = await supabase.from('events').insert({ ...publicFields(newFlyer), slug: withSuffix() }).select('id').single()
    }
    let created = result.data
    if (created && locked && (await saveSecret(created.id, newFlyer)).error) {
      // Sin el nombre real guardado, la fecha secreta no sirve: se deshace.
      await supabase.from('events').delete().eq('id', created.id)
      created = null
    }
    if (!created) {
      if (newFlyer) await supabase.storage.from(FLYERS_BUCKET).remove([newFlyer])
      return { error: 'No se pudo crear el evento. Probá de nuevo.' }
    }
    eventId = created.id
  } else {
    const { data: current } = await supabase
      .from('events')
      .select('flyer_path, is_locked, secret:event_secrets(flyer_path)')
      .eq('id', eventId)
      .maybeSingle()
    if (!current) return { error: 'El evento ya no existe.' }

    // Mientras está bloqueada, el flyer vigente es el guardado aparte; si no, el público
    // (un secreto que hubiera quedado de antes no cuenta).
    const currentFlyer = current.is_locked ? (current.secret?.flyer_path ?? null) : current.flyer_path
    const flyerPath = newFlyer ?? (removeFlyer ? null : currentFlyer)
    const failed = async () => {
      if (newFlyer) await supabase.storage.from(FLYERS_BUCKET).remove([newFlyer])
      return { error: 'No se pudieron guardar los cambios. Probá de nuevo.' }
    }

    if (locked && current.is_locked) {
      // Ya estaba bloqueada: primero la fecha (lo público sigue enmascarado) y después el
      // secreto. Si falla el secreto, queda el anterior entero, con su flyer.
      const { error } = await supabase.from('events').update(publicFields(flyerPath)).eq('id', eventId)
      if (error || (await saveSecret(eventId, flyerPath)).error) return failed()
    } else if (locked) {
      // Se bloquea ahora: primero el secreto, así el nombre real no se pierde si falla
      // el enmascarado. Si falla, se borra ese secreto recién creado.
      if ((await saveSecret(eventId, flyerPath)).error) return failed()
      const update = { ...publicFields(flyerPath), slug: baseSlug }
      let { error } = await supabase.from('events').update(update).eq('id', eventId)
      if (error?.code === '23505') {
        ;({ error } = await supabase.from('events').update({ ...update, slug: withSuffix() }).eq('id', eventId))
      }
      if (error) {
        await supabase.from('event_secrets').delete().eq('event_id', eventId)
        return failed()
      }
    } else {
      const { error } = await supabase.from('events').update(publicFields(flyerPath)).eq('id', eventId)
      if (error) return failed()
      // Al destrabarla desde el formulario, lo que estaba guardado ya pasó a la fecha. Si el
      // borrado fallara, el secreto que queda no se usa (todo mira is_locked).
      if (current.secret) {
        const { error: secretError } = await supabase.from('event_secrets').delete().eq('event_id', eventId)
        if (secretError) console.error('saveEvent: no se pudo borrar el secreto', eventId, secretError)
      }
    }
    if (currentFlyer && currentFlyer !== flyerPath) {
      await supabase.storage.from(FLYERS_BUCKET).remove([currentFlyer])
    }
  }

  if (sectors) await syncSectors(supabase, eventId, sectors)
  updateTag(EVENTS_TAG) // la web pública se actualiza al instante
  revalidatePath('/panel/eventos', 'layout') // la lista y el encabezado de la fecha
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

/** Revela una fecha secreta: el nombre, la descripción y el flyer guardados pasan a la web. */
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

  // El flyer de una fecha secreta está en event_secrets (se borra en cascada con el evento).
  const { data: secret } = await supabase.from('event_secrets').select('flyer_path').eq('event_id', id).maybeSingle()
  const { data: deleted, error } = await supabase.from('events').delete().eq('id', id).select('flyer_path, season_id').maybeSingle()
  if (error) redirect(`/panel/eventos/${id}/editar?error=borrar`)
  const flyers = [deleted?.flyer_path, deleted ? secret?.flyer_path : null].filter((p): p is string => Boolean(p))
  if (flyers.length > 0) await supabase.storage.from(FLYERS_BUCKET).remove(flyers)
  updateTag(EVENTS_TAG)
  revalidatePath('/panel/eventos', 'layout')
  // Vuelve a la lista de la temporada de la fecha borrada.
  redirect(deleted ? `/panel/eventos?temporada=${deleted.season_id ?? 'sin'}` : '/panel/eventos')
}
