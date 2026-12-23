'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCurrentUser, hasRole } from '@/lib/auth'
import { getTicketOffer, MAX_PER_ORDER, refundOrder, salesErrorMessage, startCheckout, syncOrder, transferTicket } from '@/lib/sales'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f-]{36}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type CheckoutResult = { url?: string; error?: string; needsLogin?: boolean }

/** Reserva las entradas y devuelve el link de pago de Mercado Pago. `price` es el que vio la persona. */
export async function buyTickets(
  eventId: string,
  items: { ticket_type_id: string; quantity: number; price: number }[],
  redemptionId: string | null = null,
): Promise<CheckoutResult> {
  const user = await getCurrentUser()
  if (!user) return { needsLogin: true, error: salesErrorMessage('sin_sesion') }
  if (!UUID_RE.test(eventId)) return { error: salesErrorMessage('evento_no_disponible') }

  const wanted = items.filter((i) => UUID_RE.test(i.ticket_type_id) && Number.isInteger(i.quantity) && i.quantity > 0)
  const clean = wanted.map((i) => ({ ticket_type_id: i.ticket_type_id, quantity: i.quantity }))
  const count = clean.reduce((sum, i) => sum + i.quantity, 0)
  if (count === 0) return { error: salesErrorMessage('pedido_vacio') }
  if (count > MAX_PER_ORDER) return { error: salesErrorMessage('maximo_por_compra') }

  if (redemptionId !== null && !UUID_RE.test(redemptionId)) return { error: salesErrorMessage('descuento_no_disponible') }

  // Si el precio cambió con la página abierta, no se cobra otro total: se avisa y la tabla se actualiza.
  const offer = await getTicketOffer(eventId)
  const changed = wanted.some((i) => offer.some((o) => o.ticket_type_id === i.ticket_type_id && o.price !== i.price))
  if (changed) return { error: salesErrorMessage('precio_cambio') }

  const supabase = await createClient()
  const result = await startCheckout(supabase, eventId, clean, redemptionId)
  if (!result.ok) return { error: salesErrorMessage(result.error) }
  // La página mostró el total con descuento: si el servidor no lo aplicó, no se manda a pagar el precio entero.
  if (redemptionId && !(Number(result.discount) > 0)) return { error: salesErrorMessage('descuento_no_disponible') }
  return { url: result.init_point }
}

export type TransferState = { error?: string; message?: string }

/** Pasa una entrada comprada a otra persona (si no tiene cuenta, se le crea). */
export async function transferPurchasedTicket(_prev: TransferState, formData: FormData): Promise<TransferState> {
  if (!(await getCurrentUser())) return { error: salesErrorMessage('sin_sesion') }
  const ticketId = String(formData.get('ticketId') ?? '')
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const name = String(formData.get('name') ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!UUID_RE.test(ticketId)) return { error: salesErrorMessage('entrada_no_transferible') }
  if (name.length < 2) return { error: 'Escribí el nombre de la persona.' }
  if (!EMAIL_RE.test(email)) return { error: salesErrorMessage('email_invalido') }

  const supabase = await createClient()
  const result = await transferTicket(supabase, ticketId, email, name)
  if (!result.ok) return { error: salesErrorMessage(result.error) }
  revalidatePath('/cuenta')
  // La entrada sale de la lista (y con ella el formulario): el aviso se muestra arriba de la cuenta.
  redirect(`/cuenta?pasada=${encodeURIComponent(name)}`)
}

async function requireOrganizerClient() {
  const user = await getCurrentUser()
  if (!user || !hasRole(user, 'organizador')) throw new Error(salesErrorMessage('sin_permiso'))
  return createClient()
}

/** Devuelve el pago completo de un pedido (organizador). Los QR sin usar se anulan. */
export async function refundPurchase(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizerClient()
  const orderId = String(formData.get('orderId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(orderId)) return { error: 'Pedido inválido.' }
  const result = await refundOrder(supabase, orderId)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}/entradas`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath('/panel/eventos')
  if (!result.ok) return { error: salesErrorMessage(result.error) }
}

/** Vuelve a consultar el pago en Mercado Pago (por si una notificación no llegó). */
export async function recheckPurchase(formData: FormData): Promise<{ error?: string } | void> {
  const supabase = await requireOrganizerClient()
  const orderId = String(formData.get('orderId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(orderId)) return { error: 'Pedido inválido.' }
  const result = await syncOrder(supabase, orderId)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath(`/panel/eventos/${eventId}/entradas`)
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath('/panel/eventos')
  if (!result.ok) return { error: salesErrorMessage(result.error) }
}

/** Vuelve a mandar las entradas al mail de la compra (quien compró, o un organizador desde Vendidas). */
export async function resendTickets(formData: FormData): Promise<{ error?: string } | void> {
  if (!(await getCurrentUser())) return { error: salesErrorMessage('sin_sesion') }
  const orderId = String(formData.get('orderId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  if (!UUID_RE.test(orderId)) return { error: salesErrorMessage('pedido_inexistente') }
  const supabase = await createClient()
  const { error } = await supabase.rpc('resend_order_email', { _order_id: orderId })
  if (error) return { error: salesErrorMessage(error.message) }
  revalidatePath(`/compra/${orderId}`)
  if (UUID_RE.test(eventId)) revalidatePath(`/panel/eventos/${eventId}/vendidas`)
}
