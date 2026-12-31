import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { LogoutForm } from '@/components/LogoutForm'
import { Dots } from '@/components/Dots'
import { EventName } from '@/components/EventName'
import { PageLoading } from '@/components/PageStates'
import { hasRole, requireUser } from '@/lib/auth'
import { getTestEvent, upcomingSince } from '@/lib/events'
import { firstName, formatLongWhen, formatMoney, formatShortNight, formatTime } from '@/lib/format'
import { getMyRewards } from '@/lib/rewards'
import { TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import { hasExpired, recentOrdersSince, syncOrder } from '@/lib/sales'
import { getMyRrppPass } from '@/lib/rrpp-pass'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { InviteBox } from '@/components/InviteBox'
import { RrppCard } from '@/components/RrppCard'
import { TransferTicket } from '@/components/TransferTicket'
import { getEntryOptions } from '../rewards/data'
import { MyPoints } from './MyPoints'
import { MyRedemptions } from './MyRedemptions'
import { ProfileForm } from './ProfileForm'

export const metadata: Metadata = { title: 'Mi cuenta' }

export default function AccountPage({ searchParams }: PageProps<'/cuenta'>) {
  return (
    <Suspense fallback={<PageLoading label="Cargando tu cuenta…" />}>
      <Account searchParams={searchParams} />
    </Suspense>
  )
}

const TICKET_STATUS = { valido: 'No usada', usado: 'Usada', anulado: 'Anulada' } as const
const ORDER_STATUS = { pendiente: 'Sin pagar', pagado: 'Pagada', entregado: 'Entregada', cancelado: 'Cancelada', reembolsado: 'Devuelta' } as const
const ORDER_PILL = { pendiente: 'pill-muted', pagado: 'pill-ok', entregado: 'pill-ok', cancelado: 'pill-muted', reembolsado: 'pill-bad' } as const

async function Account({ searchParams }: { searchParams: PageProps<'/cuenta'>['searchParams'] }) {
  const query = await searchParams
  const passedTo = typeof query.pasada === 'string' ? query.pasada.slice(0, 80) : null
  const user = await requireUser('/cuenta')
  const supabase = await createClient()

  // Red de seguridad: si un aviso de Mercado Pago no llegó, los pedidos recientes sin
  // confirmar se consultan al abrir la cuenta (así nadie se queda sin sus QR).
  const { data: unconfirmed } = await supabase
    .from('orders')
    .select('id')
    .eq('user_id', user.id)
    .in('status', ['pendiente', 'cancelado'])
    .not('mp_preference_id', 'is', null)
    .gte('created_at', recentOrdersSince())
    .order('created_at', { ascending: false })
    .limit(3)
  if (unconfirmed?.length) await Promise.all(unconfirmed.map((o) => syncOrder(supabase, o.id)))

  const [{ data: cards }, { data: tickets }, { data: redemptions }, { data: windows }, { data: movements }, me, origin] = await Promise.all([
    supabase.from('nfc_cards').select('id, uid, status, label').eq('user_id', user.id),
    supabase
      .from('tickets')
      .select('id, kind, status, code, order_id, order_position, rrpp_id, event_id, ticket_types(name), events(name, slug, starts_at)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
    // Los que falta usar van primero (es el orden del estado en la base).
    supabase
      .from('reward_redemptions')
      .select(
        'id, kind, name, code, status, points, discount_percent, parent_id, created_at, delivered_at, events(name, starts_at), tickets(code, status)',
      )
      .eq('user_id', user.id)
      .order('status')
      .order('created_at', { ascending: false })
      .limit(60),
    supabase.rpc('my_redemption_windows'),
    supabase
      .from('points_ledger')
      .select('id, points, reason, note, created_at, events(name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(8),
    // Si los puntos fallan, la cuenta se abre igual: lo primero es tener el QR a mano.
    getMyRewards().catch(() => null),
    getOrigin(),
  ])

  // Las fechas solo hacen falta si quedó una entrada libre sin elegir.
  const needsDate = redemptions?.some((r) => r.kind === 'entrada' && r.status === 'pendiente')
  const entryEvents = needsDate ? await getEntryOptions(user.id).catch(() => []) : []

  // Mis compras (entradas pagadas con Mercado Pago).
  const { data: orders } = await supabase
    .from('orders')
    .select('id, number, status, total, created_at, expires_at, events(name, starts_at), order_items(quantity)')
    .eq('user_id', user.id)
    .eq('kind', 'entradas')
    .neq('status', 'cancelado')
    .order('created_at', { ascending: false })
    .limit(10)

  // QR que todavía sirven (válidos y de fechas que no pasaron) y el resto, que va plegado.
  const since = upcomingSince()
  const isUpcoming = (t: NonNullable<typeof tickets>[number]) => t.status === 'valido' && !!t.events && t.events.starts_at >= since
  // Los que el RRPP tiene para invitar no son entradas suyas: van en su propia caja, igual que en /rrpp.
  const isRrpp = hasRole(user, 'rrpp')
  const isSpare = (t: NonNullable<typeof tickets>[number]) => isRrpp && t.kind === 'invitacion' && t.rrpp_id === user.id
  // El suyo es uno para toda la temporada: va en su tarjeta, no repetido en cada fecha. Abajo quedan las noches que entró.
  const pass = isRrpp ? await getMyRrppPass(supabase).catch(() => null) : null
  const mine = (tickets ?? []).filter((t) => !isSpare(t) && !(t.kind === 'rrpp' && (t.status === 'anulado' || (pass && isUpcoming(t)))))
  const upcomingTickets = mine.filter(isUpcoming).sort((a, b) => a.events!.starts_at.localeCompare(b.events!.starts_at))
  const pastTickets = mine.filter((t) => !isUpcoming(t))
  const [nextTicket, ...otherTickets] = upcomingTickets
  // Con varias para la misma fecha, los QR se ven todos juntos en la compra. Solo si la compra es propia:
  // una entrada que le pasaron conserva el pedido de quien la compró, y esa página no la puede abrir.
  const sameNight = nextTicket ? upcomingTickets.filter((t) => t.events!.slug === nextTicket.events!.slug) : []
  const together = sameNight.length > 1 && !!orders?.some((o) => o.id === nextTicket.order_id) && sameNight.every((t) => t.order_id === nextTicket.order_id)
  // Los de la fecha que está arriba; si para esa no tiene, los de la más próxima.
  const spares = (tickets ?? []).filter((t) => isSpare(t) && isUpcoming(t)).sort((a, b) => a.events!.starts_at.localeCompare(b.events!.starts_at))
  const inviteTo = spares.find((t) => t.events!.slug === nextTicket?.events!.slug) ?? spares[0]
  const nextQr = nextTicket ? await qrSvg(ticketUrl(origin, nextTicket.code)) : null

  // Una cuenta de prueba va directo a la fecha de prueba: las reales no son para ella.
  const testEvent = user.isTest && !nextTicket && !pass ? await getTestEvent().catch(() => null) : null

  const name = firstName(user.fullName)

  return (
    <div className="page">
      <p className="kicker">Mi cuenta</p>
      <h1 className="page-title">{name ? `Hola, ${name}` : 'Hola'}</h1>
      {passedTo && (
        <p className="card notice form-ok" role="status">
          Le transferiste la entrada a {passedTo}. Le llega por mail con un QR nuevo, y tu QR anterior ya no sirve.
        </p>
      )}

      {pass && <RrppCard pass={pass} link />}

      {/* ---------------- Tu próxima entrada: el QR a mano, sin buscarlo ---------------- */}
      {nextTicket && nextQr && nextTicket.events && (
        <section className="card next-ticket" aria-labelledby="proxima">
          <p className="kicker" id="proxima">{sameNight.length > 1 ? `Tenés ${sameNight.length} entradas` : 'Tu próxima entrada'}</p>
          <p className="card-title"><EventName name={nextTicket.events.name} /></p>
          <p className="muted">
            {formatLongWhen(nextTicket.events.starts_at)}
            {nextTicket.ticket_types?.name && <><br />{nextTicket.ticket_types.name}</>}
          </p>
          <div className="next-ticket-qr" role="img" aria-label="Código QR de ingreso" dangerouslySetInnerHTML={{ __html: nextQr }} />
          {together ? (
            <Link href={`/compra/${nextTicket.order_id}`} eager className="btn btn-primary btn-block">Ver los {sameNight.length} QR</Link>
          ) : (
            <Link href={`/qr/${nextTicket.code}`} eager className="btn btn-primary btn-block">Ver en grande</Link>
          )}
          {/* La key lo cierra y lo vacía al pasar una: si no, queda listo para confirmar, pero sobre la siguiente. */}
          {canTransfer(nextTicket) && <TransferTicket key={nextTicket.id} ticketId={nextTicket.id} />}
        </section>
      )}
      {inviteTo && (
        <InviteBox
          eventId={inviteTo.event_id}
          // La consulta los trae del más nuevo al más viejo.
          spares={spares.filter((t) => t.event_id === inviteTo.event_id).map(({ id, code }) => ({ id, code })).reverse()}
          isTest={user.isTest}
          label={`${inviteTo.events!.name} · ${formatShortNight(inviteTo.events!.starts_at)}`}
        />
      )}
      {/* El trabajo de organizadores y de la puerta vive aparte, en /panel. Un cliente no ve esto. */}
      {(hasRole(user, 'organizador') || hasRole(user, 'acreditador')) && (
        <Link href="/panel" className="btn btn-secondary btn-block">
          {hasRole(user, 'organizador') ? 'Abrir el panel de Rio' : 'Abrir la puerta (validar ingresos)'}
        </Link>
      )}
      {isRrpp && (
        <Link href="/rrpp" className="btn btn-secondary btn-block">Mis fechas de RRPP</Link>
      )}

      {/* ---------------- Mis tarjetas (solo si tiene) ---------------- */}
      {cards && cards.length > 0 && (
        <section className="section-block" aria-labelledby="tarjetas">
          <h2 id="tarjetas" className="block-title">Mis tarjetas</h2>
          <ul className="list">
            {cards.map((card) => (
              <li key={card.id} className="card row">
                <div>
                  <p className="card-title">Tarjeta Rio Pass{card.label ? ` · ${card.label}` : ''}</p>
                  <p className="mono muted">•• {card.uid.split(':').slice(-3).join(':')}</p>
                </div>
                <span className={`pill ${card.status === 'activa' ? 'pill-ok' : 'pill-bad'}`}>
                  {card.status === 'activa' ? 'Activa' : 'Bloqueada'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---------------- Mis entradas ---------------- */}
      {/* La próxima ya está arriba con su QR: acá van las demás. */}
      <section className="section-block" aria-labelledby="qr">
        <h2 id="qr" className={(nextTicket || pass) && otherTickets.length === 0 ? 'sr-only' : 'block-title'}>
          {nextTicket ? 'Mis otras entradas' : 'Mis entradas'}
        </h2>
        {otherTickets.length > 0 && <TicketList tickets={otherTickets} />}
        {!nextTicket && !pass && (
          <div className="empty">
            {testEvent ? (
              <>
                <p className="empty-title">No tenés entradas para {testEvent.name}</p>
                <Link href={`/eventos/${testEvent.slug}`} className="btn btn-primary">Comprar entradas</Link>
              </>
            ) : (
              <>
                <p className="empty-title">No tenés entradas para las próximas fechas</p>
                <Link href="/#eventos" className="btn btn-primary">Ver las fechas</Link>
              </>
            )}
          </div>
        )}
        {pastTickets.length > 0 && (
          <details className="past-tickets">
            <summary>Entradas anteriores ({pastTickets.length})</summary>
            <TicketList tickets={pastTickets} past />
          </details>
        )}
      </section>

      <MyRedemptions redemptions={redemptions ?? []} windows={user.isTest ? [] : (windows ?? [])} entryEvents={entryEvents} />

      {/* ---------------- Mis compras (solo si tiene) ---------------- */}
      {orders && orders.length > 0 && (
        <section className="section-block" aria-labelledby="compras">
          <h2 id="compras" className="block-title">Mis compras</h2>
          <ul className="list">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href={`/compra/${o.id}`} className="card row link-card">
                  <div>
                    <p className="card-title"><EventName name={o.events?.name ?? 'Entradas'} /></p>
                    <p className="muted">
                      <Dots
                        items={[
                          o.events && formatShortNight(o.events.starts_at),
                          entries(o.order_items.reduce((sum, item) => sum + item.quantity, 0)),
                          formatMoney(o.total),
                        ]}
                      />
                    </p>
                    <p className="muted small">Compra {o.number}</p>
                  </div>
                  {o.status === 'pendiente' && hasExpired(o.expires_at) ? (
                    <span className="pill pill-muted">Vencida</span>
                  ) : (
                    <span className={`pill ${ORDER_PILL[o.status]}`}>{ORDER_STATUS[o.status]}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <MyPoints me={me} movements={movements ?? []} />

      {/* ---------------- Mis datos ---------------- */}
      <section className="section-block" aria-labelledby="datos">
        <h2 id="datos" className="block-title">Mis datos</h2>
        <div className="card">
          <ProfileForm fullName={user.fullName} phone={user.phone} email={user.email} />
        </div>
        <div className="account-links">
          <Link href="/cuenta/contrasena">Cambiar contraseña</Link>
          <LogoutForm>Cerrar sesión</LogoutForm>
        </div>
      </section>
    </div>
  )
}

const entries = (n: number) => `${n} ${n === 1 ? 'entrada' : 'entradas'}`

type TicketRow = {
  id: string
  kind: TicketKind
  status: 'valido' | 'usado' | 'anulado'
  code: string
  order_id: string | null
  order_position: number | null
  rrpp_id: string | null
  ticket_types: { name: string } | null
  events: { name: string; slug: string; starts_at: string } | null
}

/** Se transfiere lo comprado y las invitaciones, sin usar. El QR propio del RRPP y lo canjeado con puntos, no. */
const canTransfer = (t: Pick<TicketRow, 'kind' | 'order_id' | 'status'>) =>
  t.status === 'valido' && (t.kind === 'invitacion' || (t.kind === 'entrada' && !!t.order_id))

function TicketList({ tickets, past = false }: { tickets: TicketRow[]; past?: boolean }) {
  return (
    <ul className="list">
      {tickets.map((ticket) => {
        const info = (
          <div>
            <p className="card-title"><EventName name={ticket.events?.name ?? 'Evento'} /></p>
            <p className="muted">
              <Dots items={[ticket.events && formatShortNight(ticket.events.starts_at), ticket.events && `${formatTime(ticket.events.starts_at)} h`, TICKET_KIND_LABEL[ticket.kind], ticket.ticket_types?.name]} />
            </p>
            {ticket.order_position && <p className="muted small">Entrada {ticket.order_position} de la compra</p>}
          </div>
        )
        return past ? (
          <li key={ticket.id}>
            <Link href={`/qr/${ticket.code}`} className="card row link-card">
              {info}
              {/* Entre las próximas son todas válidas: el estado solo dice algo en las anteriores. */}
              <span className="pill pill-muted">{TICKET_STATUS[ticket.status]}</span>
            </Link>
          </li>
        ) : (
          <li key={ticket.id} className="card qr-item">
            {info}
            <div className="qr-actions">
              <Link href={`/qr/${ticket.code}`} className="btn btn-secondary btn-sm">Ver QR</Link>
              {canTransfer(ticket) && <TransferTicket ticketId={ticket.id} />}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
