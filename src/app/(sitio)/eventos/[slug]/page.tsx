import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { BuyBox } from '@/components/BuyBox'
import { getCurrentUser } from '@/lib/auth'
import { flyerUrl, getPublicEvent, GOING_MIN, upcomingSince, type PublicEvent } from '@/lib/events'
import { formatLongNight, formatShortNight, formatTime } from '@/lib/format'
import { getMyDiscounts, getPointsRules } from '@/lib/rewards'
import { getTicketOffer, nowIso, type OfferItem } from '@/lib/sales'
import { siteUrl } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { EventSkeleton, EventView, HowToEnter, NoTickets, TicketsLoading } from './EventView'

export async function generateMetadata({ params }: PageProps<'/eventos/[slug]'>): Promise<Metadata> {
  const { slug } = await params
  const event = await getPublicEvent(slug)
  if (!event) return { title: 'Evento no encontrado' }
  // La imagen de vista previa sale de opengraph-image.tsx (flyer convertido a JPEG).
  const when = `${formatLongNight(event.starts_at)} · ${formatTime(event.starts_at)} h · ${event.venue}.`
  if (event.is_locked) {
    return {
      title: `${event.name} · ${formatShortNight(event.starts_at)}`,
      description: event.hint ? `Pista: ${event.hint} ${when}` : `Se revela pronto. ${when}`,
    }
  }
  // La fecha de prueba se abre solo con el link: no tiene que aparecer en Google.
  return { title: event.name, description: when, ...(event.is_test && { robots: { index: false, follow: false } }) }
}

export default function EventPage({ params }: PageProps<'/eventos/[slug]'>) {
  return (
    <Suspense fallback={<EventSkeleton />}>
      <EventDetail params={params} />
    </Suspense>
  )
}

async function EventDetail({ params }: { params: PageProps<'/eventos/[slug]'>['params'] }) {
  const { slug } = await params
  const event = await getPublicEvent(slug)
  if (!event) notFound()

  return (
    <EventView
      event={event}
      flyer={flyerUrl(event.flyer_path)}
      flyerSquare={flyerUrl(event.flyer_square_path)}
      shareUrl={`${siteUrl()}/eventos/${event.slug}`}
      goingMin={GOING_MIN}
      tickets={
        <Suspense fallback={<TicketsLoading />}>
          <TicketSales event={event} />
        </Suspense>
      }
      howTo={
        <Suspense fallback={null}>
          <HowToEnterWithSales event={event} />
        </Suspense>
      }
    />
  )
}

function isPast(event: PublicEvent) {
  return Date.parse(event.starts_at) < Date.parse(upcomingSince())
}

/** Venta online (si la fecha tiene sectores con precio): disponibilidad al momento, puntos y descuentos. */
async function TicketSales({ event }: { event: PublicEvent }) {
  const [offer, user] = await Promise.all([getTicketOffer(event.id), getCurrentUser()])
  const past = isPast(event)
  if (past || offer.length === 0) return <NoTickets past={past} />

  const [pointsPerTicket, discounts, adjusted] = await Promise.all([
    // Sin las reglas se puede comprar igual: solo no se muestra cuántos puntos suma.
    // La fecha de prueba no da puntos.
    event.is_test
      ? 0
      : getPointsRules().then(
          (rules) => rules.compra,
          () => 0,
        ),
    // Un descuento de verdad no se gasta en la prueba (ni al revés): la base tampoco lo acepta.
    user && user.isTest === event.is_test ? getMyDiscounts(event.id) : [],
    user ? withMyReservation(offer, event.id, user.id) : offer,
  ])
  return (
    <BuyBox
      eventId={event.id}
      eventSlug={event.slug}
      offer={adjusted}
      loggedIn={Boolean(user)}
      pointsPerTicket={pointsPerTicket}
      discounts={discounts}
    />
  )
}

/**
 * Su propia reserva vigente (por ejemplo, si volvió de Mercado Pago sin pagar) no le
 * cuenta en contra: al comprar de nuevo, esa reserva se reemplaza.
 */
async function withMyReservation(offer: OfferItem[], eventId: string, userId: string): Promise<OfferItem[]> {
  const supabase = await createClient()
  const { data: mine } = await supabase
    .from('orders')
    .select('order_items(ticket_type_id, quantity)')
    .eq('user_id', userId)
    .eq('event_id', eventId)
    .eq('kind', 'entradas')
    .eq('status', 'pendiente')
    .gt('expires_at', nowIso())
  const held = new Map<string, number>()
  for (const order of mine ?? []) {
    for (const item of order.order_items) {
      if (item.ticket_type_id) held.set(item.ticket_type_id, (held.get(item.ticket_type_id) ?? 0) + item.quantity)
    }
  }
  return offer.map((o) => (o.available === null ? o : { ...o, available: o.available + (held.get(o.ticket_type_id) ?? 0) }))
}

async function HowToEnterWithSales({ event }: { event: PublicEvent }) {
  await connection() // isPast mira la hora: tiene que correr en cada visita
  const offer = await getTicketOffer(event.id)
  const onSale = !isPast(event) && offer.some((o) => o.on_sale && o.available !== 0)
  return onSale ? <HowToEnter byMail={!event.is_test} /> : null
}
