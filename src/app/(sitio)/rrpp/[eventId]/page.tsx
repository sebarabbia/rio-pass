import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { GuestList, type Guest } from '@/components/GuestList'
import { InviteBox } from '@/components/InviteBox'
import { PageLoading } from '@/components/PageStates'
import { hasRole, requireUser } from '@/lib/auth'
import { upcomingSince } from '@/lib/events'
import { firstName, formatShortWhen, formatTime } from '@/lib/format'
import { whatsappLink } from '@/lib/share'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Mis QR' }

export default function RrppEventPage({ params, searchParams }: PageProps<'/rrpp/[eventId]'>) {
  return (
    <Suspense fallback={<PageLoading />}>
      <RrppEvent params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function RrppEvent({ params, searchParams }: PageProps<'/rrpp/[eventId]'>) {
  const [{ eventId }, { transferir }] = await Promise.all([params, searchParams])
  const user = await requireUser(`/rrpp/${eventId}`)
  if (!hasRole(user, 'rrpp')) notFound()

  const supabase = await createClient()
  const [{ data: event }, { data: statuses }, { data: tickets, error }, origin] = await Promise.all([
    supabase.from('events').select('id, name, starts_at').eq('id', eventId).eq('status', 'publicado').eq('is_test', user.isTest).maybeSingle(),
    supabase.rpc('rrpp_event_status'),
    // Todos los suyos: el propio, los que tiene para transferir y los que ya transfirió.
    supabase
      .from('tickets')
      .select('id, user_id, code, holder_name, holder_email, holder_phone, status, used_at, kind')
      .eq('event_id', eventId)
      .eq('rrpp_id', user.id)
      .order('created_at')
      .order('id'),
    getOrigin(),
  ])
  if (!event) notFound()

  const status = statuses?.find((s) => s.event_id === eventId)
  const when = formatShortWhen(event.starts_at)

  const all = tickets ?? []
  const own = all.find((t) => t.kind === 'rrpp' && t.status !== 'anulado')
  const isMine = (t: (typeof all)[number]) => t.user_id === user.id
  const spares = all.filter((t) => t.kind === 'invitacion' && isMine(t) && t.status === 'valido').map(({ id, code }) => ({ id, code }))
  // Los que transfirió, y los que alguien ya usó sin que los transfiriera (mandó una captura).
  const guests: Guest[] = all
    .filter((t) => t.kind !== 'rrpp' && (!isMine(t) || t.status === 'usado'))
    .map((t) => ({
      id: t.id, code: t.code, status: t.status, usedAt: t.used_at,
      name: isMine(t) ? null : (t.holder_name ?? 'Invitado'), email: isMine(t) ? null : t.holder_email, phone: t.holder_phone,
    }))
    .reverse()
  const past = event.starts_at < upcomingSince()
  const enabled = !past && !!status?.enabled
  // Tuvo y se los sacaron: no es lo mismo que no haberlos recibido nunca.
  const removed = !past && !enabled && all.length > 0
  const manager = status?.manager_name ?? null
  const hello = manager && `¡Hola ${firstName(manager)}! Soy ${user.fullName || 'RRPP de Rio'}.`
  const share = { eventId: event.id, eventName: event.name, when, origin }

  return (
    <div className="page">
      <Link href="/rrpp" className="back-link">← Mis fechas</Link>
      <p className="kicker">{when}</p>
      <h1 className="page-title"><EventName name={event.name} /></h1>

      {error ? (
        <p className="form-error" role="alert">No se pudieron cargar tus QR. Recargá la página.</p>
      ) : (
        <>
          {own && (
            <section className="card own-qr" aria-labelledby="tu-qr">
              <div>
                <h2 id="tu-qr" className="card-title">Tu QR</h2>
                <p className="muted small">{own.status === 'usado' ? `Entraste${own.used_at ? ` ${formatTime(own.used_at)} h` : ''}` : past ? 'No lo usaste' : 'Para entrar vos'}</p>
              </div>
              <Link href={`/qr/${own.code}`} className="btn btn-secondary btn-sm">Ver QR</Link>
            </section>
          )}
          {enabled ? (
            <InviteBox {...share} spares={spares} isTest={user.isTest} openId={typeof transferir === 'string' ? transferir : null} />
          ) : past ? (
            <div className="card notice"><p className="card-title">Esta fecha ya pasó</p></div>
          ) : (
            <div className="card notice">
              <p className="card-title">{removed ? 'Ya no tenés QR para esta fecha' : 'Todavía no tenés tus QR'}</p>
              <p className="muted">
                {removed
                  ? `${guests.some((g) => g.status === 'valido') ? 'Los que transferiste siguen valiendo. ' : ''}Si tenés dudas, escribile a ${manager ?? 'tu organizador'}.`
                  : `Te los entregan cuando hacés la primera difusión de la fecha. Avisale a ${manager ?? 'tu organizador'} cuando la hagas.`}
              </p>
              {hello && (
                <a
                  href={whatsappLink(status?.manager_phone, removed ? `${hello} Me quedé sin QR para ${event.name} (${when}).` : `${hello} Ya hice la primera difusión de ${event.name} (${when}).`)}
                  target="_blank" rel="noopener noreferrer" className={`btn ${removed ? 'btn-secondary' : 'btn-primary'} btn-block`}
                >
                  {removed ? 'Escribirle por WhatsApp' : 'Avisarle por WhatsApp'}
                </a>
              )}
            </div>
          )}
          {guests.length > 0 && <GuestList {...share} guests={guests} past={past} returns={enabled} />}
        </>
      )}
    </div>
  )
}
