import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { resendTickets } from '@/actions/sales'
import { ActionForm } from '@/components/ActionForm'
import { AutoRefresh } from '@/components/AutoRefresh'
import { EventName } from '@/components/EventName'
import { PageLoading } from '@/components/PageStates'
import { SubmitButton } from '@/components/SubmitButton'
import { TransferTicket } from '@/components/TransferTicket'
import { requireUser } from '@/lib/auth'
import { upcomingSince } from '@/lib/events'
import { formatLongWhen, formatMoment, formatMoney, formatShortWhen } from '@/lib/format'
import { formatPoints } from '@/lib/rewards-shared'
import { friendPath, hasExpired, syncOrder } from '@/lib/sales'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { mapsUrl } from '@/lib/venue'

export const metadata: Metadata = { title: 'Tu compra', robots: { index: false, follow: false } }

type Props = PageProps<'/compra/[orderId]'>

export default function OrderPage(props: Props) {
  return (
    <Suspense fallback={<PageLoading label="Buscando tu compra…" />}>
      <Order {...props} />
    </Suspense>
  )
}

const UUID_RE = /^[0-9a-f-]{36}$/

async function Order({ params, searchParams }: Props) {
  const [{ orderId }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(orderId)) notFound()
  const user = await requireUser(`/compra/${orderId}`)
  const supabase = await createClient()

  const load = () =>
    supabase
      .from('orders')
      .select('id, number, user_id, status, total, discount, service_fee, friend_code, expires_at, created_at, paid_at, events(name, slug, starts_at, venue, is_test), order_items(name, quantity, unit_price), payments(status, created_at, provider_payment_id)')
      .eq('id', orderId)
      .maybeSingle()
  let { data: order } = await load()
  if (!order) notFound()

  // Mientras no haya un pago registrado se le pregunta a Mercado Pago, venga de pagar o la abra desde
  // Mi cuenta: antes de decir "no pagaste" hay que estar seguros. Solo mientras el pedido todavía no tiene pagos registrados (los refrescos siguientes leen la base).
  const rawPaymentId = typeof query.payment_id === 'string' ? query.payment_id : typeof query.collection_id === 'string' ? query.collection_id : null
  const paymentId = rawPaymentId && /^\d+$/.test(rawPaymentId) ? rawPaymentId : null
  const mpStatus = typeof query.status === 'string' ? query.status : typeof query.collection_status === 'string' ? query.collection_status : null
  let unsure = false // no se pudo consultar: no se puede afirmar que no pagó
  if ((order.status === 'pendiente' || order.status === 'cancelado') && (order.payments ?? []).length === 0) {
    unsure = !(await syncOrder(supabase, orderId, paymentId)).ok
    order = (await load()).data ?? order
  }

  const [{ data: tickets }, { data: earned }, { data: mails }, { data: passed }] =
    order.status === 'pagado'
      ? await Promise.all([
          supabase.from('tickets').select('id, code, status, order_position, holder_name, ticket_types(name)').eq('order_id', orderId).eq('user_id', order.user_id).order('order_position'),
          supabase.from('points_ledger').select('points').eq('order_id', orderId).eq('reason', 'compra'),
          supabase.from('email_outbox').select('to_email, status, created_at').eq('order_id', orderId).eq('kind', 'compra').order('created_at', { ascending: false }).limit(1),
          supabase.rpc('order_passed_tickets', { _order_id: orderId }),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }]
  // Una fecha cancelada no se puede leer con la sesión del comprador: el estado lo da su propio QR.
  const { data: first } = tickets?.[0] ? await supabase.rpc('get_ticket_by_code', { _code: tickets[0].code }) : { data: null }
  const cancelled = first?.[0]?.event_status === 'cancelado'
  const origin = await getOrigin()
  const cards = await Promise.all((tickets ?? []).map(async (t) => ({ ...t, svg: t.status === 'valido' && !cancelled ? await qrSvg(ticketUrl(origin, t.code)) : null })))
  cards.sort((a, b) => Number(!!b.svg) - Number(!!a.svg)) // las que todavía sirven, primero
  const count = cards.length + (passed?.length ?? 0)
  const mail = mails?.[0]
  const isBuyer = order.user_id === user.id
  const points = (earned ?? []).reduce((sum, movement) => sum + movement.points, 0)

  const event = order.events
  const lastPayment = [...(order.payments ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  const paidWith = (order.payments ?? []).find((p) => p.status === 'aprobado' || p.status === 'reembolsado')?.provider_payment_id
  const mpOperation = paidWith?.startsWith('prueba-') ? null : paidWith // en la fecha de prueba el pago es simulado
  // En la fecha de prueba no sale ningún mail, compre quien compre.
  const canResend = cards.some((t) => t.svg) && !!event && !event.is_test && event.starts_at >= upcomingSince()
  const paidButReview = lastPayment?.status === 'aprobado' && order.status !== 'pagado' && order.status !== 'reembolsado'
  const rejected = lastPayment?.status === 'rechazado' || (!lastPayment && mpStatus === 'rejected')
  // Reservó y no pagó (cerró Mercado Pago o tocó "Volver al sitio").
  const abandoned = order.status === 'pendiente' && !unsure && !lastPayment && !paymentId && (mpStatus === null || mpStatus === 'null')
  const expired = hasExpired(order.expires_at)
  const retry = order.friend_code ? `${friendPath(order.friend_code)}#entradas` : event ? `/eventos/${event.slug}#entradas` : '/'

  let kicker = 'Tu compra'
  let title: React.ReactNode = 'Estamos confirmando tu pago'
  let text: React.ReactNode = 'Mercado Pago nos avisa en unos segundos. No cierres esta pantalla.'
  let waiting = false
  let canRetry = false
  if (order.status === 'pagado' && cancelled) {
    title = 'Esta fecha se canceló'
    text = 'Tus entradas ya no sirven para entrar. Cuando te devolvamos el pago, lo vas a ver acá y te avisamos por mail.'
  } else if (order.status === 'pagado') {
    kicker = 'Compra confirmada'
    title = <>¡Listo, nos <em>vemos</em>!</>
    text = event ? <>{event.name}<br />{formatLongWhen(event.starts_at)}</> : 'Acá están tus entradas.'
  } else if (order.status === 'reembolsado') {
    title = 'Compra devuelta'
    text = 'Te devolvimos el pago y las entradas quedaron anuladas.'
  } else if (paidButReview) {
    title = 'Recibimos tu pago'
    text = 'Lo estamos revisando y te avisamos. Si tenés dudas, escribinos con tu número de compra.'
  } else if (rejected) {
    title = 'El pago no se completó'
    text = 'Mercado Pago lo rechazó. Podés probar de nuevo con otra tarjeta.'
    canRetry = true
  } else if (abandoned) {
    title = 'No completaste el pago'
    text = expired
      ? 'La reserva ya se venció. Podés volver a comprar.'
      : 'Tus entradas siguen reservadas unos minutos más.'
    canRetry = true
  } else if (order.status === 'cancelado' && mpStatus !== 'approved') {
    title = 'Esta reserva ya no está activa'
    text = 'La reemplazaste por otra compra o se venció. Si pagaste igual, te llega por mail la confirmación de Mercado Pago y la revisamos.'
    canRetry = true
  } else if (expired && !unsure && !lastPayment && mpStatus !== 'approved') {
    title = 'La reserva venció'
    text = 'Pasaron más de 15 minutos sin pagar y las entradas se liberaron. Podés volver a comprar.'
    canRetry = true
  } else {
    waiting = true
  }

  return (
    <div className="page narrow order-page">
      <p className="kicker">{kicker}</p>
      <h1 className="page-title">{title}</h1>
      <p className="muted page-lead">{text}</p>
      {waiting && <AutoRefresh doneText="Todavía no nos llegó la confirmación. Apenas llegue, tus entradas aparecen en Mi cuenta." />}

      {count > 0 && (
        <section aria-labelledby="tus-entradas">
          <h2 id="tus-entradas" className="block-title">{count > 1 ? 'Tus entradas' : 'Tu entrada'}</h2>
          <ul className="list">
            {cards.map((t) => (
              <li key={t.id} className="card next-ticket">
                {count > 1 && <p className="card-title">Entrada {t.order_position} de {count}</p>}
                {t.svg ? (
                  <>
                    {/* La captura de cada QR tiene que decir para qué fecha es. */}
                    <p className="muted">
                      {event && <>{event.name}<br />{formatShortWhen(event.starts_at)}<br /></>}
                      {[t.ticket_types?.name, t.holder_name].filter(Boolean).join(' · ')}
                    </p>
                    <div className="next-ticket-qr" role="img" aria-label="Código QR de ingreso" dangerouslySetInnerHTML={{ __html: t.svg }} />
                    <Link href={`/qr/${t.code}`} className="btn btn-primary btn-block">Ver en grande</Link>
                    {isBuyer && <TransferTicket ticketId={t.id} />}
                  </>
                ) : (
                  <p className="muted small">{t.status === 'usado' ? 'Ya se usó para entrar.' : cancelled ? 'La fecha se canceló.' : 'Está anulada.'}</p>
                )}
              </li>
            ))}
            {(passed ?? []).map((t) => (
              <li key={t.id} className="card">
                <p className="card-title">Entrada {t.order_position} de {count}</p>
                <p className="muted">{isBuyer ? 'Se la pasaste a' : 'La pasó a'} {t.holder_name || 'otra persona'}. Le llega por mail con un QR nuevo.</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canResend && (
        <div className="order-mail">
          <p role="status">
            {mail?.status === 'enviado' ? (
              <>También te {count > 1 ? 'las' : 'la'} mandamos a <strong>{mail.to_email}</strong>.</>
            ) : mail && mail.status !== 'error' && mail.status !== 'descartado' ? (
              <>En un ratito te {count > 1 ? 'llegan' : 'llega'} también a <strong>{mail.to_email}</strong>.</>
            ) : !mail ? (
              <>Si querés, te {count > 1 ? 'las' : 'la'} mandamos también por mail.</>
            ) : (
              <>No pudimos mandarte el mail, pero tus QR sirven igual.</>
            )}
          </p>
          <ActionForm action={resendTickets} success="Listo, en un rato te llega el mail">
            <input type="hidden" name="orderId" value={order.id} />
            <SubmitButton className="btn btn-secondary btn-sm" pendingText="Mandando…">{mail ? 'Mandar de nuevo' : 'Mandar por mail'}</SubmitButton>
          </ActionForm>
        </div>
      )}

      <section className="card order-summary" aria-label="Detalle de la compra">
        {event && (
          <p className="order-event">
            <strong><EventName name={event.name} /></strong>
            <span className="muted">{formatLongWhen(event.starts_at)}</span>
            <a href={mapsUrl(event.venue)} target="_blank" rel="noopener noreferrer" className="order-venue">{event.venue}</a>
          </p>
        )}
        <ul className="order-lines">
          {order.order_items.map((item, i) => (
            <li key={i}>
              <span>
                {item.quantity} × {item.name}
              </span>
              <span>{formatMoney(Number(item.unit_price) * item.quantity)}</span>
            </li>
          ))}
          {Number(order.service_fee) > 0 && (
            <li>
              <span>Cargo por servicio</span>
              <span>{formatMoney(order.service_fee)}</span>
            </li>
          )}
        </ul>
        <p className="order-total">
          <span>Total</span>
          <strong>{formatMoney(order.total)}</strong>
        </p>
        <dl className="order-facts">
          <div>
            <dt>Compra</dt>
            <dd>{order.number}</dd>
          </div>
          {order.paid_at && (
            <div>
              <dt>Pagada</dt>
              <dd>{formatMoment(order.paid_at)}</dd>
            </div>
          )}
          {mpOperation && (
            <div>
              <dt>Operación de Mercado Pago</dt>
              <dd>{mpOperation}</dd>
            </div>
          )}
        </dl>
        {/* El renglón de esa entrada ya viene con el precio rebajado: acá solo se cuenta cuánto fue. */}
        {Number(order.discount) > 0 && <p className="order-saving">Incluye tu descuento RIO REWARDS de {formatMoney(order.discount)}.</p>}
      </section>

      {points > 0 && (
        <p className="order-points">
          <span>Sumaste {formatPoints(points)} RIO REWARDS</span>
          <Link href="/rewards">Ver premios</Link>
        </p>
      )}

      {canRetry && (
        <Link href={retry} className="btn btn-primary btn-block">
          {abandoned && !expired ? 'Completar la compra' : 'Volver a comprar'}
        </Link>
      )}
      <Link href="/cuenta" className="btn btn-secondary btn-block">Ir a mi cuenta</Link>
    </div>
  )
}
