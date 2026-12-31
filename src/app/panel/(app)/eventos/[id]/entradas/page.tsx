import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { LockIcon } from '@/components/SealedArt'
import { sameSector } from '@/lib/event-defaults'
import { formatLongNight, formatMoney, formatShortWhen, toLocalDateTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { friendPath, hasExpired, nowIso, paymentsStatus } from '@/lib/sales'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { STATUS_CHIP, STATUS_LABEL } from '../../../../_components/event-status'
import { restoreTicket } from './actions'
import { formatHour, hourInput, ticketState, type TicketView } from './ticket-math'
import { TicketsBoard } from './TicketsBoard'
import { WebPreview } from './WebPreview'

export const metadata: Metadata = { title: 'Tickets' }

type Props = PageProps<'/panel/eventos/[id]/entradas'>

const UUID_RE = /^[0-9a-f-]{36}$/
const SHORTCUTS = ['VIP +25', 'Preventa', 'General']

export default function TicketsPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando tickets…" />}>
      <Tickets {...props} />
    </Suspense>
  )
}

async function Tickets({ params }: Props) {
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}/entradas`)

  const supabase = await createClient()
  const [{ data: event }, { data: types, error }, { data: summary, error: summaryError }, { data: offer, error: offerError }, origin] = await Promise.all([
    supabase
      .from('events')
      .select('id, slug, name, starts_at, status, is_locked, service_fee_percent, secret:event_secrets(name)')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('ticket_types')
      .select('id, name, description, price, quantity, sales_start_at, sales_end_at, is_active, sale_paused, kind, valid_until, late_fee, friend_links(code, percent)')
      .eq('event_id', id)
      .order('sort_order')
      .order('name'),
    supabase.rpc('event_sales_summary', { _event_id: id }),
    // La misma función que usa la página de la fecha: la vista previa no puede mentir.
    supabase.rpc('event_ticket_offer', { _event_id: id }),
    getOrigin(),
  ])
  // Sin las ventas o la oferta se mostrarían ceros que no son.
  if (error || summaryError || offerError) throw new Error('No se pudieron cargar los tickets.')
  if (!event) notFound()

  // Cuántas se entregaron de cada cortesía.
  const courtesies = (types ?? []).filter((t) => t.is_active && t.kind === 'cortesia')
  const issued = new Map(
    await Promise.all(
      courtesies.map(async ({ id: type }) => {
        const { count } = await supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('ticket_type_id', type).neq('status', 'anulado')
        return [type, count ?? 0] as const
      }),
    ),
  )

  const now = Date.parse(nowIso())
  const feePercent = Number(event.service_fee_percent)
  const stats = new Map((summary ?? []).map((s) => [s.ticket_type_id, s]))
  const tickets = (types ?? [])
    .filter((t) => t.is_active)
    .map((t): TicketView => {
      const s = stats.get(t.id)
      const sold = s?.sold ?? 0
      const reserved = s?.reserved ?? 0
      return {
        id: t.id,
        kind: t.kind,
        name: t.name,
        description: t.description ?? '',
        price: Number(t.price),
        quantity: t.quantity,
        salesStart: toLocalDateTime(t.sales_start_at),
        salesEnd: toLocalDateTime(t.sales_end_at),
        friendPercent: t.friend_links?.percent ?? null,
        validUntil: hourInput(t.valid_until),
        lateFee: t.late_fee === null ? null : Number(t.late_fee),
        issued: issued.get(t.id) ?? 0,
        paused: t.sale_paused,
        sold,
        reserved,
        friends: s?.friends ?? 0,
        friendLink: t.friend_links ? `${origin}${friendPath(t.friend_links.code)}` : null,
        state: t.kind === 'cortesia' ? { label: t.valid_until ? `Hasta las ${formatHour(hourInput(t.valid_until)!)}` : 'Toda la noche', tone: '' } : ticketState({
          price: Number(t.price),
          paused: t.sale_paused,
          left: t.quantity === null ? null : Math.max(0, t.quantity - sold - reserved),
          onSale: s?.on_sale ?? false,
          salesStart: t.sales_start_at,
          salesEnd: t.sales_end_at,
          eventStatus: event.status,
          now,
        }),
      }
    })
  const removed = (types ?? []).filter((t) => !t.is_active)
  const shortcuts = SHORTCUTS.filter((name) => !(types ?? []).some((t) => sameSector(t.name, name)))

  // En una fecha secreta el panel muestra el nombre real; la vista previa, el de la web.
  const name = (event.is_locked && event.secret?.name) || event.name
  const isPast = Date.parse(event.starts_at) + 12 * 60 * 60 * 1000 < now
  const published = event.status === 'publicado'

  return (
    <div className="tt">
      <div className="tt-which">
        <p className="tt-which-text">
          <strong>{name}</strong>
          <span className="tt-which-day">{formatLongNight(event.starts_at).replace(/ de \d{4}$/, '')}</span>
          {isPast ? (
            <span className="pn-chip is-bad">Ya pasó</span>
          ) : (
            <span className={`pn-chip ${published ? STATUS_CHIP.publicado : event.status === 'borrador' ? 'is-warn' : STATUS_CHIP[event.status]}`}>
              {STATUS_LABEL[event.status]}
            </span>
          )}
          {event.is_locked && (
            <span className="pn-chip">
              <LockIcon /> Secreta
            </span>
          )}
        </p>
        {published && (
          <Link href={`/eventos/${event.slug}#entradas`} target="_blank" className="tt-which-web">
            Ver en la web
          </Link>
        )}
      </div>

      <Suspense fallback={null}>
        <MercadoPagoStatus />
      </Suspense>

      <div className="tt-cols">
        <div className="tt-main">
          <TicketsBoard eventId={event.id} eventName={name} tickets={tickets} shortcuts={shortcuts} feePercent={feePercent} />

          {removed.length > 0 && (
            <section className="pn-panel tt-removed" aria-labelledby="h-quitados">
              <h2 id="h-quitados" className="pn-panel-title">
                Quitados
              </h2>
              <ul>
                {removed.map((t) => (
                  <li key={t.id}>
                    <span className="fe-strong">{t.name}</span>
                    <span className="pn-muted pn-num">{t.kind === 'cortesia' ? 'Cortesía' : Number(t.price) > 0 ? formatMoney(t.price) : 'Sin precio'}</span>
                    <ActionForm action={restoreTicket} success={`${t.name} está de vuelta`}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="eventId" value={event.id} />
                      <button type="submit" className="pn-btn is-secondary is-sm">
                        Volver a poner<span className="fe-sr"> {t.name}</span>
                      </button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <WebPreview
          title={event.name}
          when={formatShortWhen(event.starts_at)}
          offer={isPast ? [] : (offer ?? []).map((o) => ({ ...o, price: Number(o.price), sales_start_at: hasExpired(o.sales_start_at) ? null : o.sales_start_at }))}
          feePercent={feePercent}
          reasons={
            isPast
              ? ['La fecha ya pasó']
              : published
                ? tickets.filter((t) => t.kind === 'venta').map((t) => `${t.name}: ${t.state.label.toLowerCase()}`)
                : [event.status === 'borrador' ? 'La fecha está en borrador' : 'La fecha está cancelada']
          }
        />
      </div>
    </div>
  )
}

/** Solo aparece si Mercado Pago no está cobrando de verdad (se consulta a la función "pagos"). */
async function MercadoPagoStatus() {
  const supabase = await createClient()
  const mp = await paymentsStatus(supabase)
  const notice = (text: string) => (
    <p className="pn-notice" role="status">
      {text}
    </p>
  )
  if (!mp.ok && mp.error === 'mp_error') return notice('Mercado Pago no está respondiendo. Si sigue así, avisale a quien maneja la web.')
  if (!mp.ok || !mp.configured) return notice('Falta conectar Mercado Pago: todavía no se puede comprar en la web.')
  if (!mp.test_mode) return null
  return mp.test_token === false
    ? notice('Mercado Pago está en modo prueba pero con la clave de producción: un pago con tarjeta real se cobra.')
    : notice('Mercado Pago está en modo prueba: los pagos no son reales.')
}
