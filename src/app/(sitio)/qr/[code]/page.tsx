import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { cache, Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { PageLoading } from '@/components/PageStates'
import { getCurrentUser, hasRole } from '@/lib/auth'
import { InviteBox } from '@/components/InviteBox'
import { KeepOffline } from '@/components/KeepOffline'
import { RrppCard } from '@/components/RrppCard'
import { formatLongWhen, formatMoney, formatShortNight, formatTime } from '@/lib/format'
import { TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import { getNextSpares, getRrppPass } from '@/lib/rrpp-pass'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'
import { createPublicClient } from '@/lib/supabase/public'
import { createClient } from '@/lib/supabase/server'
import { mapsUrl } from '@/lib/venue'

const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/
// Lo que dice al lado del sector. Una entrada comprada no necesita aclaración.
const TICKET_TAG: Record<TicketKind, string | null> = {
  invitacion: 'Sin cargo',
  entrada: null,
  rrpp: 'RRPP · intransferible',
  premio: 'Entrada canjeada con puntos',
}

// Se usa en la metadata (vista previa de WhatsApp) y en la página: una sola consulta por request.
const getTicket = cache(async (code: string) => {
  if (!CODE_RE.test(code)) return null
  const { data, error } = await createPublicClient().rpc('get_ticket_by_code', { _code: code })
  // La base no contestó: no es lo mismo que un QR que no existe (en el celular se abre la copia guardada).
  if (error) throw new Error('No se pudo leer el QR')
  return data[0] ?? null
})

export async function generateMetadata({ params }: PageProps<'/qr/[code]'>): Promise<Metadata> {
  const { code } = await params
  const [pass, ticket] = await Promise.all([getRrppPass(code).catch(() => null), getTicket(code).catch(() => null)])
  const robots = { index: false, follow: false }
  if (pass) return { title: 'QR de RRPP', robots }
  if (!ticket) return { title: 'QR no encontrado', robots }
  const kind = TICKET_KIND_LABEL[ticket.kind]
  const title = `${kind} · ${ticket.event_name}`
  const description = `${ticket.holder_name ? `${ticket.holder_name}: ` : ''}${formatLongWhen(ticket.event_starts_at)} · ${ticket.event_venue}. Mostrá tu QR en la puerta.`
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
  // Dos cosas viven en esta dirección: el QR de temporada de un RRPP y el QR de una entrada.
  const [pass, ticket] = await Promise.all([getRrppPass(code), getTicket(code)])
  if (pass) {
    return (
      <div className="page ticket-page" data-entrada>
        <KeepOffline />
        <RrppCard pass={pass} as="h1" />
        <Suspense fallback={null}>
          <PassFooter code={pass.code} active={pass.active} />
        </Suspense>
      </div>
    )
  }
  if (!ticket) return <TicketMissing />

  const origin = await getOrigin()
  const svg = await qrSvg(ticketUrl(origin, code))
  const cancelled = ticket.event_status === 'cancelado'
  const valid = ticket.status === 'valido' && !cancelled

  return (
    <div className="page ticket-page" data-entrada>
      <KeepOffline />
      <article className={`ticket${valid ? '' : ' is-invalid'}`}>
        {/* El código va primero y lo más grande posible: esto se abre en la puerta, apurado. */}
        <div className="ticket-bottom">
          {!valid && (
            <p className="ticket-banner" role="alert">
              {ticket.status === 'valido' ? 'Esta fecha se canceló.' : STATUS_BANNER[ticket.status]}
            </p>
          )}
          <div className="ticket-qr" role="img" aria-label="Código QR de ingreso" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="ticket-holder">
            <Suspense fallback={ticket.holder_name}><Holder code={code} kind={ticket.kind} name={ticket.holder_name} /></Suspense>
          </p>
          {(ticket.sector || TICKET_TAG[ticket.kind]) && (
            <p className="ticket-sector">{[ticket.sector, TICKET_TAG[ticket.kind]].filter(Boolean).join(' · ')}</p>
          )}
          {ticket.order_position && ticket.order_tickets > 1 && (
            <p className="ticket-number">Entrada {ticket.order_position} de {ticket.order_tickets}</p>
          )}
        </div>
        <div className="ticket-perf" aria-hidden="true" />
        <div className="ticket-top">
          <h1 className="ticket-event"><EventName name={ticket.event_name} /></h1>
          <dl className="ticket-meta">
            <div>
              <dt>Fecha</dt>
              <dd>{formatShortNight(ticket.event_starts_at)}</dd>
            </div>
            <div>
              <dt>Hora</dt>
              <dd>{formatTime(ticket.event_starts_at)} h</dd>
            </div>
            {ticket.late_from && ticket.late_fee && (
              <div className="is-wide">
                <dt>Vale hasta</dt>
                <dd>{formatTime(ticket.late_from)} h. Después, multa de {formatMoney(ticket.late_fee)}</dd>
              </div>
            )}
            <div className="is-wide">
              <dt>Lugar</dt>
              <dd>
                <a href={mapsUrl(ticket.event_venue)} target="_blank" rel="noopener noreferrer">{ticket.event_venue}</a>
              </dd>
            </div>
          </dl>
        </div>
      </article>

      {/* Se muestra ya lo de todos: si es de un RRPP, se cambia por lo suyo apenas se sabe. */}
      <Suspense fallback={<TicketFooter valid={valid} slug={ticket.event_slug} />}>
        <OwnerFooter code={code} kind={ticket.kind} valid={valid} slug={ticket.event_slug} />
      </Suspense>
      {ticket.kind === 'invitacion' && (
        <Suspense fallback={null}>
          <ActivateHint />
        </Suspense>
      )}
    </div>
  )
}

/** Lo que ve el RRPP dueño de este QR (null para cualquier otro). Si falla, el QR se ve igual. */
const getRrppTicket = cache(async (code: string, kind: TicketKind) => {
  if (kind !== 'invitacion') return null
  try {
    const user = await getCurrentUser()
    if (!user || !hasRole(user, 'rrpp')) return null
    const supabase = await createClient()
    const { data } = await supabase.from('tickets').select('id, event_id, user_id').eq('code', code).eq('rrpp_id', user.id).maybeSingle()
    return data && { id: data.id, eventId: data.event_id, spare: data.user_id === user.id }
  } catch {
    return null
  }
})

/** Debajo de su tarjeta, los que le quedan para invitar. Solo si la está mirando su dueño. */
async function PassFooter({ code, active }: { code: string; active: boolean }) {
  const user = await getCurrentUser().catch(() => null)
  if (!active || !user || !hasRole(user, 'rrpp')) return null
  const supabase = await createClient()
  const { data: own } = await supabase.from('rrpp_passes').select('id').eq('code', code).eq('user_id', user.id).maybeSingle()
  if (!own) return null
  const next = await getNextSpares(supabase, user.id).catch(() => null)
  return (
    <>
      <div className="ticket-tips">
        <p><strong>Sacale una captura:</strong> es el mismo toda la temporada. No la compartas: entra quien lo muestra primero.</p>
      </div>
      {next && (
        <InviteBox eventId={next.eventId} spares={next.spares} isTest={user.isTest} expanded label={`${next.event.name} · ${formatShortNight(next.event.starts_at)}`} />
      )}
      <Link href="/rrpp" className="btn btn-secondary btn-block">Mis fechas</Link>
    </>
  )
}

async function Holder({ code, kind, name }: { code: string; kind: TicketKind; name: string | null }) {
  return (await getRrppTicket(code, kind))?.spare ? 'Para un invitado' : name
}

async function OwnerFooter({ code, kind, valid, slug }: { code: string; kind: TicketKind; valid: boolean; slug: string }) {
  const own = await getRrppTicket(code, kind)
  if (!own) return <TicketFooter valid={valid} slug={slug} />
  const back = `/rrpp/${own.eventId}`
  if (!own.spare || !valid) return <TicketFooter valid={valid} slug={slug} back={back} />
  return (
    <>
      <div className="ticket-tips">
        <p><strong>Transferíselo a tu invitado:</strong> le llega por mail y suma sus puntos.</p>
      </div>
      <Link href={`${back}?transferir=${own.id}`} className="btn btn-primary btn-block">Transferir</Link>
      <Link href={back} className="btn btn-secondary btn-block">Volver a mis QR</Link>
    </>
  )
}

function TicketFooter({ valid, slug, back }: { valid: boolean; slug: string; back?: string }) {
  return (
    <>
      {valid && (
        <div className="ticket-tips">
          <p>
            <strong>Sacale una captura:</strong> sirve igual sin señal. No la compartas: entra quien la muestra primero.
          </p>
        </div>
      )}
      {back ? (
        <Link href={back} className="btn btn-secondary btn-block">Volver a mis QR</Link>
      ) : (
        <Link href={`/eventos/${slug}`} className="btn btn-secondary btn-block">Ver la fecha</Link>
      )}
    </>
  )
}

/** A quien recibió una invitación ya se le creó la cuenta: la activa, no la crea de nuevo. */
async function ActivateHint() {
  if (await getCurrentUser()) return null
  return (
    <p className="form-footnote">
      Este QR también está en tu cuenta de Rio. <Link href="/activar">Activala</Link>
    </p>
  )
}

/** Link roto o incompleto (pasa al copiarlo a mano): se explica qué hacer en vez de un 404 genérico. */
function TicketMissing() {
  return (
    // `data-sin-entrada`: el celular borra la copia que tuviera guardada de este QR (public/sw.js).
    <div className="page center" data-sin-entrada>
      <p className="kicker">QR no encontrado</p>
      <h1 className="page-title">Este QR no existe</h1>
      <p className="muted">El link está incompleto o la entrada se pasó a otra persona. Si es tuya, el QR está en Mi cuenta.</p>
      <Link href="/cuenta" className="btn btn-primary">Ir a Mi cuenta</Link>
    </div>
  )
}
