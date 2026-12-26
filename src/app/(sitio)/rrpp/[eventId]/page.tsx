import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { InvitationForm } from '@/components/InvitationForm'
import { InvitationList, type InvitationRow } from '@/components/InvitationList'
import { PageLoading } from '@/components/PageStates'
import { hasRole, requireUser } from '@/lib/auth'
import { formatShortWhen, formatTime } from '@/lib/format'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Invitaciones' }

export default function RrppEventPage({ params }: PageProps<'/rrpp/[eventId]'>) {
  return (
    <Suspense fallback={<PageLoading />}>
      <RrppEvent params={params} />
    </Suspense>
  )
}

async function RrppEvent({ params }: { params: PageProps<'/rrpp/[eventId]'>['params'] }) {
  const { eventId } = await params
  const user = await requireUser(`/rrpp/${eventId}`)
  if (!hasRole(user, 'rrpp')) notFound()

  const supabase = await createClient()
  const [{ data: event }, { data: statuses }, { data: tickets }, { data: pass }, origin] = await Promise.all([
    supabase
      .from('events')
      .select('id, name, starts_at, ticket_types(id, name, sort_order, is_active)')
      .eq('id', eventId)
      .eq('status', 'publicado')
      .eq('is_test', user.isTest)
      .maybeSingle(),
    supabase.rpc('rrpp_event_status'),
    supabase
      .from('tickets')
      .select('id, code, holder_name, holder_email, holder_phone, status, kind, ticket_types(name)')
      .eq('event_id', eventId)
      .eq('issued_by', user.id)
      .eq('kind', 'invitacion')
      .order('created_at', { ascending: false }),
    supabase
      .from('tickets')
      .select('code, status, used_at')
      .eq('event_id', eventId)
      .eq('user_id', user.id)
      .eq('kind', 'rrpp')
      .neq('status', 'anulado')
      .maybeSingle(),
    getOrigin(),
  ])
  if (!event) notFound()

  const status = statuses?.find((s) => s.event_id === eventId)
  const when = formatShortWhen(event.starts_at)

  if (!status?.enabled) {
    return (
      <div className="page">
        <Link href="/rrpp" className="back-link">← Mis fechas</Link>
        <p className="kicker">{when}</p>
        <h1 className="page-title"><EventName name={event.name} /></h1>
        <div className="card notice">
          <p className="card-title">Todavía no podés mandar invitaciones</p>
          <p className="muted">
            Te entregan los QRs cuando hacés la primera difusión de la fecha.
            {status?.manager_name ? ` Avisale a ${status.manager_name} cuando la hagas.` : ' Avisale a tu organizador cuando la hagas.'}
          </p>
        </div>
      </div>
    )
  }

  const rows: InvitationRow[] = (tickets ?? []).map((t) => ({ ...t, sector: t.ticket_types?.name ?? null }))
  const left = Math.max(0, status.quota - status.used)
  const capLeft = status.cap != null ? Math.max(0, status.cap - status.cap_used) : null
  const sectors = event.ticket_types.filter((s) => s.is_active).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'es'))
  const blockedReason =
    capLeft === 0
      ? 'Se llegó al tope de invitaciones de esta fecha: ya no se pueden mandar más.'
      : status.quota <= 1
        ? 'Para esta fecha tenés solo tu QR para entrar.'
        : status.used > status.quota
          ? 'Ya usaste todas tus invitaciones.'
          : 'Ya usaste todas tus invitaciones. Si anulás una sin usar, se libera el lugar.'

  return (
    <div className="page">
      <Link href="/rrpp" className="back-link">← Mis fechas</Link>
      <p className="kicker">{when}</p>
      <h1 className="page-title"><EventName name={event.name} /></h1>

      <div className="card quota-card">
        <p className="quota-big">{capLeft === null ? left : Math.min(left, capLeft)}</p>
        <p className="points-label">invitaciones te quedan</p>
        {/* El tope de la fecha solo importa cuando es lo que limita. */}
        {capLeft !== null && capLeft > 0 && capLeft < left && <p className="muted small">Es lo que queda para toda la fecha.</p>}
      </div>

      <InvitationForm
        eventId={event.id}
        eventName={event.name}
        when={when}
        origin={origin}
        sectors={sectors}
        disabled={left === 0 || capLeft === 0}
        disabledReason={blockedReason}
        voidedCodes={rows.filter((r) => r.status === 'anulado').map((r) => r.code)}
      />

      <section className="section-block" aria-labelledby="mis-invitaciones">
        <h2 id="mis-invitaciones" className="block-title">Tus invitados ({rows.filter((r) => r.status !== 'anulado').length})</h2>
        <InvitationList rows={rows} eventId={event.id} eventName={event.name} when={when} origin={origin} />
      </section>

      {pass && (
        <Link href={`/qr/${pass.code}`} className="card row link-card">
          <span>
            <span className="card-title">Tu QR</span>
            <span className="muted small">
              {pass.status === 'usado' ? `Ya entraste${pass.used_at ? ` a las ${formatTime(pass.used_at)} h` : ''}.` : 'Es solo para vos: no se puede pasar.'}
            </span>
          </span>
          <span className="link-hint">Ver QR</span>
        </Link>
      )}
    </div>
  )
}
