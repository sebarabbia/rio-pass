import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { InvitationForm } from '@/components/InvitationForm'
import { InvitationList, type InvitationRow } from '@/components/InvitationList'
import { formatShortNight, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'

export const metadata: Metadata = { title: 'Cortesías' }

type Props = PageProps<'/panel/eventos/[id]/cortesias'>

const UUID_RE = /^[0-9a-f-]{36}$/
const LIMIT = 50

export default function CourtesiesPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando cortesías…" />}>
      <Courtesies {...props} />
    </Suspense>
  )
}

async function Courtesies({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}/cortesias`)

  // Los links viejos de "Invitaciones" filtraban la lista de QR, que ahora está en Ventas.
  const legacy = new URLSearchParams({ vista: 'qr' })
  for (const key of ['q', 'origen', 'rrpp']) {
    const value = query[key]
    if (typeof value === 'string' && value) legacy.set(key, value)
  }
  if (legacy.size > 1) redirect(`/panel/eventos/${id}/vendidas?${legacy.toString()}`)

  const supabase = await createClient()
  // Cortesías del panel: invitaciones que no son de un RRPP (las entradas canjeadas con puntos son kind 'premio').
  const [{ data: event }, { data: tickets }, { count }, { data: rrpps }, origin] = await Promise.all([
    supabase.from('events').select('id, name, starts_at, is_test, ticket_types(id, name, sort_order, is_active)').eq('id', id).maybeSingle(),
    supabase
      .from('tickets')
      .select('id, code, holder_name, holder_email, holder_phone, status, kind, ticket_types(name), issuer:profiles!tickets_issued_by_fkey(full_name)')
      .eq('event_id', id)
      .eq('kind', 'invitacion')
      .is('rrpp_id', null)
      .order('created_at', { ascending: false })
      .limit(LIMIT),
    supabase
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', id)
      .eq('kind', 'invitacion')
      .is('rrpp_id', null)
      .neq('status', 'anulado'),
    // Para completar los datos al escribir el nombre de un RRPP.
    supabase
      .from('profiles')
      .select('id, full_name, email, phone, is_test, user_roles!user_roles_user_id_fkey!inner(role)')
      .eq('user_roles.role', 'rrpp')
      .order('full_name'),
    getOrigin(),
  ])
  if (!event) notFound()

  const rows: InvitationRow[] = (tickets ?? []).map((t) => ({
    ...t,
    sector: t.ticket_types?.name ?? null,
    issuer: t.issuer?.full_name ?? null,
  }))
  // En la fecha de prueba, los RRPP de prueba; en las demás, los de verdad.
  const people = (rrpps ?? []).flatMap((r) =>
    r.is_test === event.is_test && r.full_name && r.email ? [{ id: r.id, name: r.full_name, email: r.email, phone: r.phone }] : [],
  )
  const sectors = event.ticket_types
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'es'))
  const when = `${formatShortNight(event.starts_at)} ${formatTime(event.starts_at)} h`
  const total = count ?? 0

  return (
    <div className="pn-cols fe-courtesy">
      <section className="pn-panel fe-inv fe-send" aria-labelledby="h-enviar">
        <div className="pn-panel-head">
          <h2 id="h-enviar" className="pn-panel-title">Enviar una cortesía</h2>
          {/* En el celular la lista queda debajo del formulario: esto lleva directo. */}
          {total > 0 && <a href="#enviadas" className="pn-link pn-small fe-jump">Ver {total === 1 ? 'la enviada' : `las ${total} enviadas`}</a>}
        </div>
        {/* Fecha secreta: los mensajes a los invitados usan el nombre público ("Fecha secreta"). */}
        <InvitationForm eventId={event.id} eventName={event.name} when={when} origin={origin} sectors={sectors} people={people} />
      </section>

      <section id="enviadas" className="pn-panel is-flush fe-inv fe-recent" aria-labelledby="h-ultimas">
        <div className="pn-panel-head">
          <h2 id="h-ultimas" className="pn-panel-title">
            Cortesías enviadas <span className="gn-title-count">{total}</span>
          </h2>
          {rows.length === LIMIT && (
            <Link href={`/panel/eventos/${event.id}/vendidas?vista=qr&origen=organizadores`} className="pn-link pn-small">
              Ver todas
            </Link>
          )}
        </div>
        {rows.length === 0 ? (
          <div className="pn-empty">
            <p>Todavía no enviaste ninguna.</p>
          </div>
        ) : (
          <InvitationList rows={rows} eventId={event.id} eventName={event.name} when={when} origin={origin} showIssuer />
        )}
      </section>
    </div>
  )
}
