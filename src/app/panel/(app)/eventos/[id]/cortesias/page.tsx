import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { InvitationForm } from '@/components/InvitationForm'
import { InvitationList, type InvitationRow } from '@/components/InvitationList'
import { formatShortDay, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'

export const metadata: Metadata = { title: 'Enviar cortesías' }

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

  // Los links viejos de "Invitaciones" filtraban la lista de QR, que ahora está en Vendidas y cortesías.
  const legacy = new URLSearchParams({ vista: 'qr' })
  for (const key of ['q', 'origen', 'rrpp']) {
    const value = query[key]
    if (typeof value === 'string' && value) legacy.set(key, value)
  }
  if (legacy.size > 1) redirect(`/panel/eventos/${id}/vendidas?${legacy.toString()}`)

  const supabase = await createClient()
  // Cortesías del panel: invitaciones que no son de un RRPP (las entradas canjeadas con puntos son kind 'premio').
  const [{ data: event }, { data: tickets }, { count }, origin] = await Promise.all([
    supabase.from('events').select('id, name, starts_at, ticket_types(id, name, sort_order, is_active)').eq('id', id).maybeSingle(),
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
    getOrigin(),
  ])
  if (!event) notFound()

  const rows: InvitationRow[] = (tickets ?? []).map((t) => ({
    ...t,
    sector: t.ticket_types?.name ?? null,
    issuer: t.issuer?.full_name ?? null,
  }))
  const sectors = event.ticket_types
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'es'))
  const when = `${formatShortDay(event.starts_at)} ${formatTime(event.starts_at)} h`
  const total = count ?? 0

  return (
    <div className="pn-cols fe-courtesy">
      <section className="pn-panel fe-inv fe-send" aria-labelledby="h-enviar">
        <div className="pn-panel-head">
          <h2 id="h-enviar" className="pn-panel-title">Enviar una cortesía</h2>
        </div>
        <p className="pn-muted pn-small">
          Como organizador regalás sin límite y tus cortesías no cuentan para el tope de QR sin cargo. El QR queda en la
          cuenta del invitado y se lo mandás por WhatsApp.
        </p>
        {/* Fecha secreta: los mensajes a los invitados usan el nombre público ("Fecha secreta"). */}
        <InvitationForm eventId={event.id} eventName={event.name} when={when} origin={origin} sectors={sectors} />
        <p className="pn-muted pn-small">
          Los RRPP regalan sus propios QR: se habilitan en{' '}
          <Link href={`/panel/eventos/${event.id}/rrpp`} className="pn-link">RRPP de esta fecha</Link>.
        </p>
      </section>

      <section className="pn-panel is-flush fe-inv fe-recent" aria-labelledby="h-ultimas">
        <div className="pn-panel-head">
          <div>
            <h2 id="h-ultimas" className="pn-panel-title">Últimas cortesías enviadas</h2>
            <p className="pn-panel-note">
              {total === 1 ? '1 cortesía' : `${total} cortesías`} en esta fecha, sin contar las anuladas
            </p>
          </div>
          <Link href={`/panel/eventos/${event.id}/vendidas?vista=qr&origen=organizadores`} className="pn-link pn-small">
            Ver todas en Vendidas y cortesías
          </Link>
        </div>
        {rows.length === 0 ? (
          <div className="pn-empty">
            <p>Todavía no se enviaron cortesías para esta fecha: completá el formulario para mandar la primera.</p>
            <a href="#inv-name" className="pn-btn is-secondary is-sm">Enviar la primera</a>
          </div>
        ) : (
          <InvitationList rows={rows} eventId={event.id} eventName={event.name} when={when} origin={origin} showIssuer />
        )}
      </section>
    </div>
  )
}
