import 'server-only'
import { cache } from 'react'
import { MAX_PER_ORDER } from '@/lib/sales-shared'
import { SUPABASE_URL } from '@/lib/supabase/config'
import { createPublicClient } from '@/lib/supabase/public'
import type { createClient } from '@/lib/supabase/server'

// Venta de entradas: todo lo que mueve plata pasa por la Edge Function "pagos"
// (supabase/functions/pagos), que tiene las credenciales de Mercado Pago y la
// clave de servicio. Desde acá solo se le pide cosas con la sesión del usuario.

type Supabase = Awaited<ReturnType<typeof createClient>>

export type OfferItem = {
  ticket_type_id: string
  name: string
  description: string | null
  price: number
  available: number | null
  on_sale: boolean
  /** Cuándo empieza a venderse; null si ya empezó o no tiene fecha. */
  sales_start_at: string | null
  /** Descuento del ticket amigo, o null si este tipo no tiene. */
  friend_percent: number | null
  service_fee_percent: number
}

/** Sectores a la venta de una fecha, con disponibilidad al momento (una consulta por request). */
export const getTicketOffer = cache(async (eventId: string): Promise<OfferItem[]> => {
  const { data } = await createPublicClient().rpc('event_ticket_offer', { _event_id: eventId })
  return (data ?? []).map((o) => ({
    ...o,
    price: Number(o.price),
    service_fee_percent: Number(o.service_fee_percent ?? 0),
    sales_start_at: o.sales_start_at && !hasExpired(o.sales_start_at) ? o.sales_start_at : null,
  }))
})

// Mensajes de los errores que devuelven la función y la base.
const ERRORS: Record<string, string> = {
  sin_sesion: 'Ingresá a tu cuenta para comprar.',
  demasiados_intentos: 'Hiciste varios intentos de compra seguidos. Esperá un rato y probá de nuevo.',
  mp_no_configurado: 'La venta online todavía no está habilitada. Probá más tarde.',
  evento_no_disponible: 'Esta fecha ya no está a la venta.',
  sector_no_disponible: 'Esa entrada no está a la venta en este momento.',
  sin_cupo: 'No quedan suficientes entradas de ese tipo. Probá con menos o con otra.',
  maximo_por_compra: `Podés comprar hasta ${MAX_PER_ORDER} entradas por compra.`,
  cantidad_invalida: 'Elegí cuántas entradas querés.',
  precio_cambio: 'El precio cambió mientras elegías. Revisá el total y volvé a tocar pagar.',
  compra_reemplazada: 'Abriste otra compra al mismo tiempo. Seguí con esa o volvé a tocar pagar.',
  amigo_sin_entrada: 'Por cada ticket amigo tenés que llevar una entrada a precio completo.',
  amigo_no_disponible: 'El ticket amigo ya no está disponible. Revisá el total y volvé a tocar pagar.',
  pedido_vacio: 'Elegí al menos una entrada.',
  descuento_no_disponible: 'Ese descuento ya se usó o no está disponible. Probá sin él.',
  descuento_en_uso: 'Ese descuento está reservado en otra compra sin terminar. Esperá 15 minutos o comprá sin él.',
  entrada_no_transferible: 'Esa entrada no se puede pasar.',
  entrada_no_valida: 'Esa entrada ya se usó o fue anulada.',
  evento_pasado: 'La fecha ya pasó.',
  destinatario_sin_cuenta: 'No se pudo crear la cuenta de esa persona. Revisá el email.',
  mismo_destinatario: 'Esa entrada ya es tuya.',
  evento_cancelado: 'Esta fecha se canceló: la entrada no se puede pasar.',
  pedido_inexistente: 'No encontramos esa compra.',
  sin_entradas_validas: 'Esa compra no tiene entradas para mandar: ya se usaron, se pasaron o se anularon.',
  sin_email: 'Esa cuenta no tiene un mail cargado.',
  mail_reciente: 'Ya pediste ese mail hace poco. Revisá spam o promociones, y si no aparece probá más tarde.',
  email_invalido: 'Ese email no parece válido.',
  sin_permiso: 'No tenés permiso para hacer esto.',
  sin_pago_aprobado: 'Este pedido no tiene un pago aprobado para devolver.',
  mp_error: 'Mercado Pago no respondió. Probá de nuevo en un rato.',
}

export function salesErrorMessage(code: string | undefined) {
  return (code && ERRORS[code]) || 'No se pudo completar la operación. Probá de nuevo.'
}

type PagosResponse<T> = ({ ok: true } & T) | { ok: false; error: string }

async function callPagos<T>(supabase: Supabase, body: Record<string, unknown>): Promise<PagosResponse<T>> {
  const { data, error } = await supabase.functions.invoke('pagos', { body, timeout: 15_000 })
  if (error) {
    // Los errores "esperables" vienen en el cuerpo con status 4xx.
    let code = 'mp_error'
    try {
      const context = (error as { context?: Response }).context
      const payload = context ? await context.json() : null
      if (payload?.error) code = payload.error
    } catch {
      /* sin cuerpo */
    }
    return { ok: false, error: code }
  }
  return { ok: true, ...(data as T) }
}

/**
 * items: quantity son las entradas a precio completo y friend, los tickets amigo.
 * expectedTotal: el total que vio la persona; si la base calcula otro, no se cobra.
 * redemptionId: un canje de descuento de RIO REWARDS para aplicar a esta compra (opcional).
 */
export function startCheckout(
  supabase: Supabase,
  eventId: string,
  items: { ticket_type_id: string; quantity: number; friend: number }[],
  expectedTotal: number,
  redemptionId: string | null = null,
) {
  return callPagos<{ order_id: string; init_point: string; discount?: number; is_test?: boolean }>(supabase, {
    action: 'checkout',
    event_id: eventId,
    items,
    expected_total: expectedTotal,
    redemption_id: redemptionId,
  })
}

export function syncOrder(supabase: Supabase, orderId: string, paymentId?: string | null) {
  return callPagos<{ order_status: string }>(supabase, { action: 'sync', order_id: orderId, payment_id: paymentId ?? null })
}

export function transferTicket(supabase: Supabase, ticketId: string, email: string, name: string) {
  return callPagos<{ ticket_id: string }>(supabase, { action: 'transfer', ticket_id: ticketId, email, name })
}

export function refundOrder(supabase: Supabase, orderId: string) {
  return callPagos<{ order_status: string }>(supabase, { action: 'refund', order_id: orderId })
}

export function paymentsStatus(supabase: Supabase) {
  return callPagos<{ configured: boolean; test_mode: boolean; test_token?: boolean | null }>(supabase, { action: 'status' })
}

/** ¿Está conectado el Gmail que manda las entradas? null si no se pudo consultar. */
export async function mailsConfigured(): Promise<boolean | null> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/mails`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    return res.ok ? Boolean((await res.json()).configured) : null
  } catch {
    return null
  }
}

/** ¿Ya pasó esta fecha/hora? (fuera del render para no usar Date.now() en componentes) */
export function hasExpired(iso: string | null) {
  return !!iso && new Date(iso).getTime() < Date.now()
}

/** Desde cuándo se revisan solos los pedidos sin confirmar: un pago se puede hacer
 *  hasta 15 minutos después de reservar, así que alcanza con la última media hora. */
export function recentOrdersSince() {
  return new Date(Date.now() - 30 * 60 * 1000).toISOString()
}

export function nowIso() {
  return new Date().toISOString()
}
