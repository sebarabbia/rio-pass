import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { InvitationList, type InvitationRow } from '@/components/InvitationList'
import { PageLoading } from '@/components/PageStates'
import { TransferTicket } from '@/components/TransferTicket'
import { hasRole, requireUser } from '@/lib/auth'
import { formatShortWhen, formatTime } from '@/lib/format'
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
  const [{ eventId }, query] = await Promise.all([params, searchParams])
  const passedTo = typeof query.pasada === 'string' ? query.pasada.slice(0, 80) : null
  const user = await requireUser(`/rrpp/${eventId}`)
  if (!hasRole(user, 'rrpp')) notFound()

  const supabase = await createClient()
  const [{ data: event }, { data: statuses }, { data: tickets, error }, origin] = await Promise.all([
    supabase.from('events').select('id, name, starts_at').eq('id', eventId).eq('status', 'publicado').eq('is_test', user.isTest).maybeSingle(),
    supabase.rpc('rrpp_event_status'),
    // Todos los suyos: el propio, los que tiene para transferir y los que ya transfirió.
    supabase
      .from('tickets')
      .select('id, user_id, code, holder_name, holder_email, holder_phone, status, used_at, kind, ticket_types(name)')
      .eq('event_id', eventId)
      .eq('rrpp_id', user.id)
      .order('created_at', { ascending: false })
      .order('id'),
    getOrigin(),
  ])
  if (!event) notFound()

  const status = statuses?.find((s) => s.event_id === eventId)
  const when = formatShortWhen(event.starts_at)
  const back = `/rrpp/${event.id}`

  if (!status?.enabled) {
    return (
      <div className="page">
        <Link href="/rrpp" className="back-link">← Mis fechas</Link>
        <p className="kicker">{when}</p>
        <h1 className="page-title"><EventName name={event.name} /></h1>
        <div className="card notice">
          <p className="card-title">Todavía no tenés tus QR</p>
          <p className="muted">
            Te los entregan cuando hacés la primera difusión de la fecha.
            {status?.manager_name ? ` Avisale a ${status.manager_name} cuando la hagas.` : ' Avisale a tu organizador cuando la hagas.'}
          </p>
        </div>
      </div>
    )
  }

  const all = tickets ?? []
  // El suyo va primero y cuenta como uno más.
  const mine = all.filter((t) => t.user_id === user.id && t.status !== 'anulado').sort((a, b) => Number(b.kind === 'rrpp') - Number(a.kind === 'rrpp'))
  const passed: InvitationRow[] = all
    .filter((t) => t.user_id !== user.id)
    .map(({ id, code, holder_name, holder_email, holder_phone, status, ticket_types }) => ({
      id, code, holder_name, holder_email, holder_phone, status, sector: ticket_types?.name ?? null,
    }))
  const passedCount = passed.filter((r) => r.status !== 'anulado').length

  return (
    <div className="page">
      <Link href="/rrpp" className="back-link">← Mis fechas</Link>
      <p className="kicker">{when}</p>
      <h1 className="page-title"><EventName name={event.name} /></h1>

      {passedTo && (
        <p className="card notice form-ok" role="status">
          Le transferiste el QR a {passedTo}. {user.isTest ? 'Es una prueba: no le llega el mail.' : 'Le llega por mail. También se lo podés mandar por WhatsApp desde acá abajo.'}
        </p>
      )}
      {error && <p className="form-error" role="alert">No se pudieron cargar tus QR. Recargá la página.</p>}

      <section className="section-block" aria-labelledby="mis-qr">
        <h2 id="mis-qr" className="block-title">Tus QR ({mine.length} de {mine.length + passedCount})</h2>
        {mine.length === 0 && !error && (
          <div className="empty">
            <p className="empty-title">Ya transferiste todos</p>
          </div>
        )}
        <ul className="list">
          {mine.map((t, i) => {
            const own = t.kind === 'rrpp'
            const used = t.status === 'usado'
            return (
              <li key={t.id} className="card qr-item">
                <div className="row">
                  <div>
                    <p className="card-title">QR {i + 1}</p>
                    <p className="muted small">{own ? 'El tuyo para entrar' : (t.ticket_types?.name ?? 'Para transferir')}</p>
                  </div>
                  {used && <span className="pill pill-muted">Usado{t.used_at ? ` ${formatTime(t.used_at)} h` : ''}</span>}
                </div>
                <div className="qr-actions">
                  <Link href={`/qr/${t.code}`} className={`btn ${own ? 'btn-primary' : 'btn-secondary'} btn-sm`}>Ver QR</Link>
                  {!own && !used && <TransferTicket ticketId={t.id} back={back} />}
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      {passed.length > 0 && (
        <section className="section-block" aria-labelledby="transferidos">
          <h2 id="transferidos" className="block-title">Transferidos ({passedCount})</h2>
          <InvitationList rows={passed} eventId={event.id} eventName={event.name} when={when} origin={origin} voidNote="El QR vuelve a vos." />
        </section>
      )}
    </div>
  )
}
