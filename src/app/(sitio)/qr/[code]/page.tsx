import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, Suspense } from 'react'
import { Logo } from '@/components/Logo'
import { PageLoading } from '@/components/PageStates'
import { formatLongDay, formatShortDay, formatTime } from '@/lib/format'
import { TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'
import { createPublicClient } from '@/lib/supabase/public'

const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/
// Lo que dice arriba de la entrada.
const TICKET_TAG: Record<TicketKind, string> = {
  invitacion: 'Invitación sin cargo',
  entrada: 'Entrada',
  rrpp: 'RRPP · intransferible',
  premio: 'Entrada canjeada con puntos',
}

// Se usa en la metadata (vista previa de WhatsApp) y en la página: una sola consulta por request.
const getTicket = cache(async (code: string) => {
  if (!CODE_RE.test(code)) return null
  const { data } = await createPublicClient().rpc('get_ticket_by_code', { _code: code })
  return data?.[0] ?? null
})

export async function generateMetadata({ params }: PageProps<'/qr/[code]'>): Promise<Metadata> {
  const { code } = await params
  const ticket = await getTicket(code)
  const robots = { index: false, follow: false }
  if (!ticket) return { title: 'QR no encontrado', robots }
  const kind = TICKET_KIND_LABEL[ticket.kind]
  const title = `${kind} · ${ticket.event_name}`
  const description = `${ticket.holder_name ? `${ticket.holder_name}: ` : ''}${formatLongDay(ticket.event_starts_at)} · ${formatTime(ticket.event_starts_at)} h · ${ticket.event_venue}. Mostrá tu QR en la puerta.`
  return { title, description, robots, openGraph: { title, description }, twitter: { title, description } }
}

export default function TicketPage({ params }: PageProps<'/qr/[code]'>) {
  return (
    <Suspense fallback={<PageLoading label="Cargando tu QR…" />}>
      <Ticket params={params} />
    </Suspense>
  )
}

const STATUS_BANNER = {
  usado: 'Este QR ya se usó para ingresar.',
  anulado: 'Este QR fue anulado y no permite el ingreso.',
} as const

async function Ticket({ params }: { params: PageProps<'/qr/[code]'>['params'] }) {
  const { code } = await params
  const ticket = await getTicket(code)
  if (!ticket) return <TicketMissing />

  const origin = await getOrigin()
  const svg = await qrSvg(ticketUrl(origin, code))
  const cancelled = ticket.event_status === 'cancelado'
  const valid = ticket.status === 'valido' && !cancelled

  return (
    <div className="page ticket-page">
      <article className={`ticket${valid ? '' : ' is-invalid'}${ticket.kind === 'rrpp' ? ' is-rrpp' : ''}`}>
        <div className="ticket-top">
          <div className="ticket-brand">
            <Logo className="ticket-logo" title="Rio" />
            <span className="ticket-kind">{TICKET_TAG[ticket.kind]}</span>
          </div>
          <h1 className="ticket-event">{ticket.event_name}</h1>
          <dl className="ticket-meta">
            <div>
              <dt>Fecha</dt>
              <dd>{formatShortDay(ticket.event_starts_at)}</dd>
            </div>
            <div>
              <dt>Hora</dt>
              <dd>{formatTime(ticket.event_starts_at)} h</dd>
            </div>
            <div className="is-wide">
              <dt>Lugar</dt>
              <dd>{ticket.event_venue}</dd>
            </div>
          </dl>
        </div>
        <div className="ticket-perf" aria-hidden="true" />
        <div className="ticket-bottom">
          {!valid && (
            <p className="ticket-banner" role="alert">
              {ticket.status === 'valido' ? 'Esta fecha se canceló.' : STATUS_BANNER[ticket.status]}
            </p>
          )}
          <div className="ticket-qr" role="img" aria-label="Código QR de ingreso" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="ticket-holder">{ticket.holder_name}</p>
          {ticket.sector && <p className="ticket-sector">{ticket.sector}</p>}
          {ticket.order_position && ticket.order_tickets > 1 && (
            <p className="ticket-number">Entrada {ticket.order_position} de {ticket.order_tickets}</p>
          )}
        </div>
      </article>

      {valid && (
        <div className="ticket-tips">
          <p><strong>Sacale una captura ahora.</strong> En la playa a veces no hay señal y la captura sirve igual.</p>
          <p className="muted">Sirve para un solo ingreso y entra quien lo muestra primero: no publiques el QR ni este link.</p>
          <p className="muted">En la puerta, subí el brillo de la pantalla para que se lea rápido.</p>
        </div>
      )}

      <Link href={`/eventos/${ticket.event_slug}`} className="btn btn-secondary btn-block">
        Ver el evento
      </Link>
      {ticket.kind === 'premio' ? (
        <p className="muted small center-text">
          Esta entrada se canjeó con puntos. <Link href="/rewards">Mirá qué más se puede canjear en RIO REWARDS</Link>.
        </p>
      ) : (
        <p className="muted small center-text">
          Cada noche que venís suma puntos, y los puntos se cambian por premios.{' '}
          <Link href="/rewards">Sumá puntos en RIO REWARDS</Link> o <Link href="/registro">creá tu cuenta</Link>.
        </p>
      )}
    </div>
  )
}

/** Link roto o incompleto (pasa al copiarlo a mano): se explica qué hacer en vez de un 404 genérico. */
function TicketMissing() {
  return (
    <div className="page center">
      <p className="kicker">QR no encontrado</p>
      <h1 className="page-title">Este QR no existe</h1>
      <p className="muted">Puede que el link esté incompleto (pasa al copiarlo a mano). Pedile a quien te lo mandó que te lo reenvíe. Si pasaste la entrada a otra persona, este QR dejó de existir y vale el que le llegó a ella.</p>
      <Link href="/" className="btn btn-primary">Ver próximas fechas</Link>
    </div>
  )
}
