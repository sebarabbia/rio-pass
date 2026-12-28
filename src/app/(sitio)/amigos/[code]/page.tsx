import type { Metadata } from 'next'
import { Suspense } from 'react'
import { BuyBox } from '@/components/BuyBox'
import { Link } from '@/components/Link'
import { getCurrentUser } from '@/lib/auth'
import { flyerUrl, getPublicEvent, GOING_MIN, type PublicEvent, upcomingSince } from '@/lib/events'
import { formatLongNight, formatTime } from '@/lib/format'
import { getPointsRules } from '@/lib/rewards'
import { friendPath, getFriendOffer, type OfferItem, withMyReservation } from '@/lib/sales'
import { siteUrl } from '@/lib/site'
import { EventSkeleton, EventView, HowToEnter, NoTickets, TicketsLoading } from '../../eventos/[slug]/EventView'

type Props = PageProps<'/amigos/[code]'>

/** La fecha y la entrada del link, o null si ya no sirve. */
async function readLink(params: Props['params']) {
  const { code } = await params
  const offer = await getFriendOffer(code)
  const event = offer && (await getPublicEvent(offer.eventSlug))
  return event ? { code, event, item: offer.item } : null
}

// Es un link secreto: no va a los buscadores, y la vista previa es la de la fecha, sin nombrar el descuento.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await readLink(params).catch(() => null)
  const robots = { index: false, follow: false }
  if (!link) return { title: 'Entradas', robots }
  const { event } = link
  return { title: event.name, description: `${formatLongNight(event.starts_at)} · ${formatTime(event.starts_at)} h · ${event.venue}.`, robots }
}

export default function FriendPage({ params }: Props) {
  return (
    <Suspense fallback={<EventSkeleton />}>
      <FriendEvent params={params} />
    </Suspense>
  )
}

/** La misma página de la fecha, con una sola entrada: la del link, a su precio. */
async function FriendEvent({ params }: Pick<Props, 'params'>) {
  const link = await readLink(params)
  if (!link) {
    return (
      <div className="page narrow center">
        <h1 className="page-title">Este link no está disponible</h1>
        <p className="muted">Preguntale a quien te lo pasó.</p>
        <Link href="/#eventos" className="btn btn-primary btn-block">Ver las fechas</Link>
      </div>
    )
  }
  const { code, event, item } = link

  return (
    <EventView
      event={event}
      flyer={flyerUrl(event.flyer_path)}
      flyerSquare={flyerUrl(event.flyer_square_path)}
      shareUrl={`${siteUrl()}/eventos/${event.slug}`} // la pública: el link de amigos no se reparte desde acá
      goingMin={GOING_MIN}
      tickets={
        <Suspense fallback={<TicketsLoading />}>
          <FriendSales code={code} event={event} item={item} />
        </Suspense>
      }
      howTo={item.on_sale && item.available !== 0 ? <HowToEnter byMail={!event.is_test} /> : null}
    />
  )
}

async function FriendSales({ code, event, item }: { code: string; event: PublicEvent; item: OfferItem }) {
  const user = await getCurrentUser()
  const [pointsPerTicket, offer] = await Promise.all([
    // Sin las reglas se puede comprar igual. La fecha de prueba no da puntos.
    event.is_test
      ? 0
      : getPointsRules().then(
          (rules) => rules.compra,
          () => 0,
        ),
    user ? withMyReservation([item], event.id, user.id) : [item],
  ])
  if (Date.parse(event.starts_at) < Date.parse(upcomingSince())) return <NoTickets past />
  // Sin los descuentos de RIO REWARDS: no se suman al precio de amigos.
  return <BuyBox eventId={event.id} path={friendPath(code)} offer={offer} loggedIn={Boolean(user)} pointsPerTicket={pointsPerTicket} discounts={[]} friendCode={code} />
}
