'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCurrentUser, hasRole } from '@/lib/auth'
import { getFriendOffer, getTicketOffer, type OfferItem, refundOrder, salesErrorMessage, startCheckout, syncOrder, transferTicket } from '@/lib/sales'
import { MAX_PER_ORDER } from '@/lib/sales-shared'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f-]{36}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type CheckoutResult = { url?: string; error?: string; needsLogin?: boolean }

/** Lo elegido, con lo que vio la persona (precio y cargo) para avisarle si cambió. */
export type WantedTicket = {
  ticket_type_id: string
  quantity: number
  price: number
  service_fee_percent: number
}

/**
 * Reserva las entradas y devuelve el link de pago de Mercado Pago. `total` es el que vio la persona.
 * `friendCode`: el código del link de ticket amigo, si entró por uno.
 */
export async function buyTickets(
  eventId: string,
  items: WantedTicket[],
  total: number,
  redemptionId: string | null = null,
  friendCode: string | null = null,
): Promise<CheckoutResult> {
  const user = await getCurrentUser()
  if (!user) return { needsLogin: true, error: salesErrorMessage('sin_sesion') }
  if (!UUID_RE.test(eventId)) return { error: salesErrorMessage('evento_no_disponible') }

  const wanted = items.filter((i) => UUID_RE.test(i.ticket_type_id) && Number.isInteger(i.quantity) && i.quantity > 0)
  const count = wanted.reduce((sum, i) => sum + i.quantity, 0)
  if (count === 0) return { error: salesErrorMessage('pedido_vacio') }
  if (count > MAX_PER_ORDER) return { error: salesErrorMessage('maximo_por_compra') }

  if (!Number.isFinite(total) || total < 0) return { error: salesErrorMessage('precio_cambio') }
  if (redemptionId !== null && !UUID_RE.test(redemptionId)) return { error: salesErrorMessage('descuento_no_disponible') }

  // Si el precio cambió con la página abierta, no se cobra otro total: se avisa y la tabla se actualiza.
  let offer: OfferItem[]
  if (friendCode === null) {
    offer = await getTicketOffer(eventId)
  } else {
    const friend = await getFriendOffer(String(friendCode)).catch(() => undefined)
    if (friend === undefined) return { error: salesErrorMessage(undefined) }
    if (friend === null) return { error: salesErrorMessage('amigo_no_disponible') }
    offer = [friend.item]
  }
  const changed = wanted.some((i) => {
    const now = offer.find((o) => o.ticket_type_id === i.ticket_type_id)
    if (!now) return false // salió de la venta: lo contesta la base
    return now.price !== i.price || now.service_fee_percent !== i.service_fee_percent
  })
  if (changed) return { error: salesErrorMessage('precio_cambio') }

  const clean = wanted.map((i) => ({ ticket_type_id: i.ticket_type_id, quantity: i.quantity, ...(friendCode !== null && { friend_code: friendCode }) }))
  const supabase = await createClient()
  const result = await startCheckout(supabase, eventId, clean, total, redemptionId)
  if (!result.ok) return { error: salesErrorMessage(result.error) }
  // La página mostró el total con descuento: si el servidor no lo aplicó, no se manda a pagar el precio entero.
  if (redemptionId && !(Number(result.discount) > 0)) return { error: salesErrorMessage('descuento_no_disponible') }
  // Fecha de prueba: ya quedó paga, sin pasar por Mercado Pago. Se sigue en este mismo sitio.
  if (result.is_test) return { url: `/compra/${result.order_id}?pago=1` }
  return { url: result.init_point }
}

export type TransferState = { error?: string; message?: string }

/** A dónde se vuelve después de transferir: Mi cuenta o la fecha del RRPP. */
const BACK_RE = /^\/rrpp\/[0-9a-f-]{36}$/

/** Transfiere una entrada comprada o una invitación a otra persona (si no tiene cuenta, se le crea). */
export async function transferTicketTo(_prev: TransferState, formData: FormData): Promise<TransferState> {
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
  const back = String(formData.get('back') ?? '')
  const page = BACK_RE.test(back) ? back : '/cuenta'
  revalidatePath('/cuenta')
  revalidatePath('/rrpp')
  if (page !== '/cuenta') revalidatePath(page)
  // La entrada sale de la lista (y con ella el formulario): el aviso se muestra arriba de la página.
  redirect(`${page}?pasada=${encodeURIComponent(name)}`)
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
