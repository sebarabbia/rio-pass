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
 * Le entrega a cada RRPP `quantity` QR para la fecha (contando su pase). Con `change`, se los cambia a
 * quien ya los tiene; sin eso, a quien ya los tiene no lo toca. Devuelve a cuántos les llegó.
 */
export async function deliverRrppQrs(eventId: string, ids: string[], quantity: number, change: boolean): Promise<{ error?: string; count?: number }> {
  const supabase = await requireOrganizer()
  if (!UUID_RE.test(eventId) || !Array.isArray(ids) || ids.length === 0 || !ids.every((id) => UUID_RE.test(id))) {
    return { error: 'Datos inválidos. Recargá la página.' }
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return { error: ERRORS.cantidad_invalida }
  const { data, error } = await supabase.rpc('deliver_rrpp_qrs', { _event_id: eventId, _rrpp_ids: ids, _quantity: quantity, _change: change === true })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
  return { count: data }
}

/** Le quita la fecha a un RRPP: se anulan los QR que no usó ni transfirió. */
export async function removeRrppAccess(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizer()
  const eventId = String(formData.get('eventId') ?? '')
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(eventId) || !UUID_RE.test(id)) return { error: 'Datos inválidos. Recargá la página.' }
  const { error } = await supabase.rpc('set_rrpp_access', { _event_id: eventId, _rrpp_ids: [id], _enabled: false })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo guardar. Probá de nuevo.' }
  revalidate(eventId)
}
