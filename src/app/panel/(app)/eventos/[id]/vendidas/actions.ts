'use server'

import { revalidatePath } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'

const UUID_RE = /^[0-9a-f-]{36}$/

// Códigos que devuelve void_ticket.
const ERRORS: Record<string, string> = {
  qr_inexistente: 'Ese QR ya no existe.',
  qr_no_anulable: 'Solo se pueden anular QR que no se usaron.',
  sin_permiso: 'No tenés permiso para anular QR.',
}

/**
 * Anula un QR que no se usó. En una compra no devuelve la plata: sirve para sacar de
 * circulación entradas ya devueltas en Mercado Pago (devolución parcial) o un código filtrado.
 */
export async function voidTicket(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizer()
  const ticketId = String(formData.get('ticketId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(ticketId) || !UUID_RE.test(eventId)) return { error: 'Datos inválidos. Recargá la página.' }

  const { data: ticket } = await supabase.from('tickets').select('id').eq('id', ticketId).eq('event_id', eventId).maybeSingle()
  if (!ticket) return { error: ERRORS.qr_inexistente }

  const { error } = await supabase.rpc('void_ticket', { _ticket_id: ticketId })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo anular. Probá de nuevo.' }

  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}/entradas`) // libera cupo del sector
  revalidatePath(`/panel/eventos/${eventId}/cortesias`)
  revalidatePath(`/panel/eventos/${eventId}/rrpp`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath('/panel/eventos')
  revalidatePath(`/rrpp/${eventId}`)
  revalidatePath('/rrpp')
}
