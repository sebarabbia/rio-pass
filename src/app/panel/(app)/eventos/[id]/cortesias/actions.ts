'use server'

import { revalidatePath } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'

const UUID_RE = /^[0-9a-f-]{36}$/

// Códigos que devuelven deliver_rrpp_qrs y set_rrpp_access.
const ERRORS: Record<string, string> = {
  evento_inexistente: 'La fecha ya no existe.',
  cantidad_invalida: 'Poné una cantidad entre 1 y 1000.',
  tope_alcanzado: 'Con esa cantidad se pasa el tope de la fecha. Entregá menos o subí el tope en Editar.',
  sin_permiso: 'No tenés permiso para entregar QRs.',
}

function revalidate(eventId: string) {
  revalidatePath(`/panel/eventos/${eventId}/cortesias`)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath('/panel/eventos')
  revalidatePath(`/rrpp/${eventId}`)
  revalidatePath('/rrpp')
}

/**
 * Le entrega a un RRPP `quantity` QR para la fecha (contando su pase). Con `change`, se los cambia si
 * ya los tiene; sin eso, si ya los tiene no lo toca. Devuelve 1 si le llegaron y 0 si no.
 */
export async function deliverRrppQrs(eventId: string, rrppId: string, quantity: number, change: boolean): Promise<{ error?: string; count?: number }> {
  const supabase = await requireOrganizer()
  if (!UUID_RE.test(eventId) || !UUID_RE.test(rrppId)) {
    return { error: 'Datos inválidos. Recargá la página.' }
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return { error: ERRORS.cantidad_invalida }
  const { data, error } = await supabase.rpc('deliver_rrpp_qrs', { _event_id: eventId, _rrpp_ids: [rrppId], _quantity: quantity, _change: change === true })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
  return { count: data }
}

/** Le quita los de invitar a un RRPP: se anulan los que no usó ni transfirió. El suyo es de toda la temporada y queda. */
export async function removeRrppAccess(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(eventId) || !UUID_RE.test(id)) return { error: 'Datos inválidos. Recargá la página.' }
  const { error } = await supabase.rpc('set_rrpp_access', { _event_id: eventId, _rrpp_ids: [id], _enabled: false })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}
