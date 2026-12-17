'use server'

import { revalidatePath } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'

const UUID_RE = /^[0-9a-f-]{36}$/

// Códigos que devuelve set_rrpp_access.
const ERRORS: Record<string, string> = {
  evento_inexistente: 'La fecha ya no existe.',
  extra_invalido: 'Los QR extra van de 0 a 50.',
  sin_permiso: 'No tenés permiso para habilitar RRPP.',
}

function revalidate(eventId: string) {
  revalidatePath(`/panel/eventos/${eventId}/rrpp`)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath('/panel/eventos')
  revalidatePath(`/rrpp/${eventId}`)
  revalidatePath('/rrpp')
}

/** Habilita o deshabilita uno o varios RRPP para la fecha (ids separados por coma). */
export async function setRrppAccess(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const ids = String(formData.get('ids') ?? '').split(',').filter((id) => UUID_RE.test(id))
  const enabled = formData.get('enabled') === '1'
  if (!UUID_RE.test(eventId) || ids.length === 0) return { error: 'Datos inválidos. Recargá la página.' }
  const { error } = await supabase.rpc('set_rrpp_access', { _event_id: eventId, _rrpp_ids: ids, _enabled: enabled })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}

/** QR extra para un RRPP que se lo ganó (además de los de la fecha). */
export async function setRrppExtra(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  const extra = Number(formData.get('extra'))
  if (!UUID_RE.test(eventId) || !UUID_RE.test(id)) return { error: 'Datos inválidos. Recargá la página.' }
  if (!Number.isInteger(extra) || extra < 0 || extra > 50) return { error: ERRORS.extra_invalido }
  const { error } = await supabase.rpc('set_rrpp_access', { _event_id: eventId, _rrpp_ids: [id], _enabled: true, _extra: extra })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}
