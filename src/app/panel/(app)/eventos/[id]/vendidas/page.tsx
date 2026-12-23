import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { recheckPurchase, refundPurchase, resendTickets } from '@/actions/sales'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { getEventDashboard, type EventDashboard, type Origin } from '@/lib/dashboard'
import { formatMoney, formatShortDay, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import type { TicketKind } from '@/lib/rewards-shared'
import { hasExpired, mailsConfigured } from '@/lib/sales'
import { invitationMessage, whatsappLink } from '@/lib/share'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { voidTicket } from './actions'

export const metadata: Metadata = { title: 'Vendidas y cortesías' }

type Props = PageProps<'/panel/eventos/[id]/vendidas'>

const UUID_RE = /^[0-9a-f-]{36}$/
const ORDERS_LIMIT = 200
const TICKETS_LIMIT = 300

const ORDER_STATUS = { pendiente: 'Pendiente', pagado: 'Pagado', entregado: 'Entregado', cancelado: 'Cancelado', reembolsado: 'Devuelto' } as const
const ORDER_CHIP = { pendiente: '', pagado: 'is-ok', entregado: 'is-ok', cancelado: '', reembolsado: 'is-bad' } as const
const MAIL_STATUS: Record<string, string> = {
  pendiente: 'Mail en espera',
  enviando: 'Mail en espera',
  enviado: 'Mail enviado',
  error: 'El mail no salió',
  descartado: 'Mail no enviado',
}
const ATTENTION: Record<string, string> = {
  sin_cupo: 'Se pagó cuando ya no había cupo: decidí si la devolvés.',
  monto_distinto: 'El monto pagado no coincide: no se emitieron QR. Revisalo en Mercado Pago.',
  reembolso_con_uso: 'Se devolvió pero alguna entrada ya se había usado.',
  pago_duplicado: 'Pagó dos veces la misma compra: devolvé uno de los pagos desde Mercado Pago.',
  en_disputa: 'El comprador abrió una disputa en Mercado Pago: respondela desde tu cuenta de Mercado Pago.',
  contracargo: 'Hubo un contracargo: se anularon los QR sin usar.',
  reembolso_parcial: 'Mercado Pago registra una devolución parcial: revisá qué entradas anular.',
  descuento_repetido: 'Se pagó con un descuento que ya se había usado en otra compra o estaba cancelado: decidí si la devolvés.',
  sin_sector: 'El sector de esta compra ya no existe: no se emitieron QR. Devolvé el pago.',
}

// De dónde salió cada QR: compra (order_id), pase propio de un RRPP (kind 'rrpp'), entrada
// canjeada con puntos (kind 'premio'), invitado de un RRPP (rrpp_id) o cortesía del panel (el resto).
const ORIGINS = {
  todos: 'Todos',
  compras: 'Compras',
  organizadores: 'Cortesías del panel',
  rrpp: 'Invitados de RRPP',
  pases: 'Pases de RRPP',
  canjeadas: 'Canjeadas con puntos',
} as const
type OriginFilter = keyof typeof ORIGINS
const ORIGIN_LABEL: Record<Origin, string> = {
  compra: 'Compra',
  organizador: 'Cortesía del panel',
  rrpp: 'Invitado de RRPP',
  pase: 'Pase de RRPP',
  premio: 'Canjeada con puntos',
}

const STATES = { todos: 'Todos', valido: 'Válidos', usado: 'Usados', anulado: 'Anulados' } as const
type StateFilter = keyof typeof STATES
const TICKET_STATUS = {
  valido: { label: 'Válido', chip: 'is-ok' },
  usado: { label: 'Usado', chip: '' },
  anulado: { label: 'Anulado', chip: 'is-bad' },
} as const

type Filters = { vista: 'compras' | 'qr'; ver: string | null; q: string | null; origen: string | null; estado: string | null; rrpp: string | null }

function pick<T extends object>(options: T, value: unknown, fallback: keyof T): keyof T {
  return typeof value === 'string' && Object.hasOwn(options, value) ? (value as keyof T) : fallback
}

export default function SoldPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando ventas y cortesías…" />}>
      <Sold {...props} />
    </Suspense>
  )
}

async function Sold({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}/vendidas`)

  const showAll = query.ver === 'todos'
  const rawQ = typeof query.q === 'string' ? query.q.slice(0, 60) : ''
  // Se sacan caracteres que tienen significado en los filtros de la API.
  const q = rawQ.replace(/[,()%*\\]/g, ' ').trim()
  const originFilter = pick(ORIGINS, query.origen, 'todos') as OriginFilter
  const stateFilter = pick(STATES, query.estado, 'todos') as StateFilter
  const rrppFilter = typeof query.rrpp === 'string' && UUID_RE.test(query.rrpp) ? query.rrpp : null
  const filtering = Boolean(q) || originFilter !== 'todos' || stateFilter !== 'todos' || Boolean(rrppFilter)
  // Los links viejos (?origen=…, ?rrpp=…) abren directo la lista de QR.
  const view = query.vista === 'qr' || query.vista === 'compras' ? query.vista : filtering ? 'qr' : 'compras'

  const base = `/panel/eventos/${id}/vendidas`
  const current: Filters = {
    vista: view,
    ver: showAll ? 'todos' : null,
    q: rawQ || null,
    origen: originFilter === 'todos' ? null : originFilter,
    estado: stateFilter === 'todos' ? null : stateFilter,
    rrpp: rrppFilter,
  }
  const link = (changes: Partial<Filters>) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...current, ...changes })) if (value) params.set(key, value)
    return params.size ? `${base}?${params.toString()}` : base
  }

  const supabase = await createClient()
  const [{ data: event }, dash, { data: summary }, { data: alerts }] = await Promise.all([
    supabase.from('events').select('id, name, starts_at').eq('id', id).maybeSingle(),
    // Si falla, la página igual muestra las listas (los números quedan en "—").
    getEventDashboard(id).catch(() => null),
    supabase.rpc('event_sales_summary', { _event_id: id }),
    supabase
      .from('orders')
      .select('id, attention, buyer:profiles!orders_user_id_fkey(full_name, email)')
      .eq('event_id', id)
      .eq('kind', 'entradas')
      .not('attention', 'is', null)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  if (!event) notFound()

  const reserved = (summary ?? []).reduce((sum, s) => sum + s.reserved, 0)
  const figure = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString('es-AR'))

  return (
    <>
      <ul className="pn-panel fe-strip" aria-label="Números de la fecha">
        <Stat label="Vendidas" value={figure(dash?.by_origin.compra)} sub={dash ? (dash.revenue.orders === 1 ? '1 compra pagada' : `${dash.revenue.orders} compras pagadas`) : undefined} href={link({ vista: 'qr', origen: 'compras', estado: null, rrpp: null, q: null })} />
        <Stat label="Recaudado" value={dash ? formatMoney(dash.revenue.total) : '—'} href={link({ vista: 'compras', q: null })} />
        <Stat label="Reservadas ahora" value={figure(reserved)} sub="Compras sin pagar todavía" />
        <Stat label="Cortesías del panel" value={figure(dash?.by_origin.organizador)} href={link({ vista: 'qr', origen: 'organizadores', estado: null, rrpp: null, q: null })} />
        <Stat
          label="Invitados de RRPP"
          value={figure(dash?.by_origin.rrpp)}
          sub={dash?.by_origin.pase ? `Sin contar ${dash.by_origin.pase === 1 ? 'el pase' : `${dash.by_origin.pase} pases`} de RRPP` : undefined}
          href={link({ vista: 'qr', origen: 'rrpp', estado: null, rrpp: null, q: null })}
        />
        {dash && dash.by_origin.premio > 0 && (
          <Stat
            label="Canjeadas con puntos"
            value={figure(dash.by_origin.premio)}
            href={link({ vista: 'qr', origen: 'canjeadas', estado: null, rrpp: null, q: null })}
          />
        )}
        <Stat label="Anulados" value={figure(dash?.tickets.void)} href={link({ vista: 'qr', estado: 'anulado', origen: null, rrpp: null, q: null })} />
      </ul>

      {alerts && alerts.length > 0 && (
        <div className="pn-notice fe-notice" role="alert">
          <strong>Compras para revisar ({alerts.length})</strong>
          <ul className="fe-alert-list">
            {alerts.map((o) => (
              <li key={o.id}>
                <span className="fe-strong">{o.buyer?.full_name || o.buyer?.email || 'Sin nombre'}</span>: {ATTENTION[o.attention ?? ''] ?? o.attention}
              </li>
            ))}
          </ul>
          {view === 'qr' && (
            <Link href={link({ vista: 'compras', q: null })} className="fe-notice-link">Ver compras</Link>
          )}
        </div>
      )}

      <nav className="fe-seg" aria-label="Qué ver">
        <Link href={link({ vista: 'compras', q: null })} aria-current={view === 'compras' ? 'page' : undefined} scroll={false}>
          Compras
        </Link>
        <Link href={link({ vista: 'qr', q: null })} aria-current={view === 'qr' ? 'page' : undefined} scroll={false}>
          QR emitidos <span className="fe-seg-count">{figure(dash?.tickets.issued)}</span>
        </Link>
      </nav>

      <Suspense fallback={<PanelLoading label={view === 'compras' ? 'Cargando compras…' : 'Cargando QR…'} />}>
        {view === 'compras' ? (
          <Orders eventId={event.id} base={base} q={q} rawQ={rawQ} showAll={showAll} toggleHref={link({ vista: 'compras', ver: showAll ? null : 'todos' })} />
        ) : (
          <Tickets
            event={event}
            base={base}
            q={q}
            rawQ={rawQ}
            showAll={showAll}
            originFilter={originFilter}
            stateFilter={stateFilter}
            rrppFilter={rrppFilter}
            filtering={filtering}
            counts={dash?.tickets ?? null}
            link={link}
          />
        )}
      </Suspense>
    </>
  )
}

function Stat({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const body = (
    <>
      <span className="fe-stat-label">{label}</span>
      <span className="fe-stat-value">{value}</span>
      {sub && <span className="fe-stat-sub">{sub}</span>}
    </>
  )
  return (
    <li className="fe-stat">
      {href ? (
        <Link href={href} className="fe-stat-link">
          {body}
        </Link>
      ) : (
        <div className="fe-stat-link">{body}</div>
      )}
    </li>
  )
}

/** Compras por la web (Mercado Pago), con devolución y revisión del pago. */
async function Orders({ eventId, base, q, rawQ, showAll, toggleHref }: { eventId: string; base: string; q: string; rawQ: string; showAll: boolean; toggleHref: string }) {
  const supabase = await createClient()
  // Al buscar se mira todo (también canceladas y vencidas) y se filtra en la base, no solo en las últimas.
  const all = showAll || Boolean(q)
  let ordersQuery = supabase
    .from('orders')
    .select('id, number, status, total, discount, attention, created_at, expires_at, mp_preference_id, buyer:profiles!orders_user_id_fkey(full_name, email), order_items(name, quantity), payments(id, provider_payment_id), email_outbox(kind, status, created_at)')
    .eq('event_id', eventId)
    .eq('kind', 'entradas')
    .order('created_at', { ascending: false })
    .limit(ORDERS_LIMIT)
  if (!all) ordersQuery = ordersQuery.in('status', ['pagado', 'reembolsado', 'pendiente'])
  if (q) {
    const [{ data: people }, { data: paid }] = await Promise.all([
      supabase.from('profiles').select('id').or(`full_name.ilike.%${q}%,email.ilike.%${q}%`).limit(100),
      supabase.from('payments').select('order_id').eq('provider_payment_id', q).limit(5),
    ])
    const peopleIds = (people ?? []).map((p) => p.id)
    const orderIds = (paid ?? []).flatMap((p) => (p.order_id ? [p.order_id] : []))
    const filters = [`number.ilike.%${q}%`]
    if (peopleIds.length) filters.push(`user_id.in.(${peopleIds.join(',')})`)
    if (orderIds.length) filters.push(`id.in.(${orderIds.join(',')})`)
    ordersQuery = ordersQuery.or(filters.join(','))
  }
  const [{ data: orders }, mails] = await Promise.all([ordersQuery, mailsConfigured()])

  // Reservas que vencieron sin ningún pago: no son compras (se ven con "Ver también canceladas").
  const visible = (orders ?? []).filter((o) => all || !(o.status === 'pendiente' && hasExpired(o.expires_at) && o.payments.length === 0))

  return (
    <section className="pn-panel is-flush" aria-labelledby="h-compras">
      <div className="pn-panel-head">
        <h2 id="h-compras" className="pn-panel-title">Compras</h2>
        <Link href={toggleHref} className="pn-link pn-small" scroll={false}>
          {showAll ? 'Ocultar canceladas y vencidas' : 'Ver también canceladas y vencidas'}
        </Link>
      </div>
      {mails === false && (
        <div className="pn-notice fe-notice" role="alert">
          <strong>Falta conectar el Gmail que manda las entradas</strong>
          <p>Hasta entonces, los QR se ven solo en la cuenta de cada persona. Los mails pendientes salen solos cuando lo conectes.</p>
        </div>
      )}
      <Form action={base} className="fe-filters" role="search" aria-label="Buscar compras">
        <input type="hidden" name="vista" value="compras" />
        {showAll && <input type="hidden" name="ver" value="todos" />}
        <label className="pn-field fe-filter-grow">
          <span>Buscar</span>
          <input name="q" type="search" placeholder="Número de compra, nombre, email u operación de Mercado Pago" defaultValue={rawQ} maxLength={60} />
        </label>
        <button type="submit" className="pn-btn is-secondary">Buscar</button>
      </Form>
      {visible.length === 0 && q ? (
        <div className="pn-empty">
          <p>No hay compras con “{rawQ}”.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="pn-empty">
          <p>Todavía no hay compras: cuando alguien compre por la web, aparece acá. Revisá que los sectores tengan precio.</p>
          <Link href={`/panel/eventos/${eventId}/entradas`} className="pn-btn is-secondary is-sm">Ir a Entradas</Link>
        </div>
      ) : (
        <div className="pn-table-wrap">
          <table className="pn-table is-stack">
            <thead>
              <tr>
                <th scope="col">Comprador</th>
                <th scope="col">Detalle</th>
                <th scope="col" className="is-num">Total</th>
                <th scope="col">Estado</th>
                <th scope="col">Fecha</th>
                <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => {
                const expired = o.status === 'pendiente' && hasExpired(o.expires_at)
                const buyer = o.buyer?.full_name || 'Sin nombre'
                const unpaid = o.status === 'pendiente' || o.status === 'cancelado'
                const canRecheck = (unpaid && Boolean(o.mp_preference_id)) || Boolean(o.attention)
                const mail = o.email_outbox.filter((m) => m.kind === 'compra').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
                return (
                  <tr key={o.id} className={o.attention ? 'fe-row-attention' : undefined}>
                    <td>
                      <span className="fe-strong">{buyer}</span>
                      {o.buyer?.email && <span className="pn-cell-sub">{o.buyer.email}</span>}
                    </td>
                    <td data-label="Detalle">
                      {o.order_items.map((item, index) => (
                        <span key={index} className="fe-line">
                          {item.quantity} × {item.name}
                        </span>
                      ))}
                      <span className="pn-cell-sub">Compra {o.number}</span>
                      {o.payments.map((p) => p.provider_payment_id && <span key={p.id} className="pn-cell-sub">Operación {p.provider_payment_id}</span>)}
                    </td>
                    <td className="is-num" data-label="Total">
                      {formatMoney(o.total)}
                      {o.discount > 0 && <span className="pn-cell-sub">Con {formatMoney(o.discount)} de descuento RIO REWARDS</span>}
                    </td>
                    <td data-label="Estado">
                      <span className="fe-chips">
                        <span className={`pn-chip ${expired ? '' : ORDER_CHIP[o.status]}`}>{expired ? 'Vencida' : ORDER_STATUS[o.status]}</span>
                        {o.attention && <span className="pn-chip is-warn">Revisar</span>}
                      </span>
                      {o.status === 'pagado' && mail && <span className="pn-cell-sub">{MAIL_STATUS[mail.status] ?? mail.status}</span>}
                    </td>
                    <td data-label="Fecha" className="pn-num">
                      {formatShortDay(o.created_at)}
                      <span className="pn-cell-sub">{formatTime(o.created_at)}</span>
                    </td>
                    <td className="fe-actions-cell">
                      <div className="fe-row-actions">
                        {o.status === 'pagado' && (
                          <ActionForm action={refundPurchase} success="Devolución pedida a Mercado Pago" error="No se pudo devolver. Revisalo en Mercado Pago.">
                            <input type="hidden" name="orderId" value={o.id} />
                            <input type="hidden" name="eventId" value={eventId} />
                            <ConfirmSubmit message={`¿Devolver ${formatMoney(o.total)} a ${buyer}? Sus QR sin usar se anulan y se le descuentan los puntos que sumaron.`} className="pn-btn is-danger is-sm">
                              Devolver
                            </ConfirmSubmit>
                          </ActionForm>
                        )}
                        {o.status === 'pagado' && (
                          <ActionForm action={resendTickets} success="Mail en camino">
                            <input type="hidden" name="orderId" value={o.id} />
                            <input type="hidden" name="eventId" value={eventId} />
                            <button type="submit" className="pn-btn is-secondary is-sm">Reenviar mail</button>
                          </ActionForm>
                        )}
                        {canRecheck && (
                          <ActionForm action={recheckPurchase} success="Pago revisado" error="Mercado Pago no respondió.">
                            <input type="hidden" name="orderId" value={o.id} />
                            <input type="hidden" name="eventId" value={eventId} />
                            <button type="submit" className="pn-btn is-secondary is-sm">Revisar pago</button>
                          </ActionForm>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {(orders?.length ?? 0) === ORDERS_LIMIT && <p className="fe-panel-foot">Se muestran las últimas {ORDERS_LIMIT} compras.</p>}
    </section>
  )
}

/** Igual que "origin" en event_dashboard. */
function ticketOrigin(t: { order_id: string | null; kind: TicketKind; rrpp_id: string | null }): Origin {
  if (t.order_id) return 'compra'
  if (t.kind === 'rrpp') return 'pase'
  if (t.kind === 'premio') return 'premio'
  return t.rrpp_id ? 'rrpp' : 'organizador'
}

/** Qué pasa al anular: los puntos se mueven solos en la base (trigger tickets_voided_points). */
function voidMessage(from: Origin, name: string) {
  switch (from) {
    case 'pase':
      return `¿Anular el pase de ${name}? Para sacarle la fecha entera, deshabilitalo en RRPP.`
    case 'compra':
      return `¿Anular la entrada comprada de ${name}? No se devuelve la plata: para eso está “Devolver”, en Compras. Se descuentan los puntos que sumó esa entrada.`
    case 'premio':
      return `¿Anular la entrada canjeada de ${name}? Ese QR deja de servir y se le devuelven solos los puntos que pagó. Si le salió en una caja sorpresa, vuelve a su cuenta y puede elegir otra vez la fecha: para quitársela del todo, cancelá el canje en Puntos, Canjes.`
    default:
      return `¿Anular el QR de ${name}? Ya no va a poder entrar con él.`
  }
}

type TicketsProps = {
  event: { id: string; name: string; starts_at: string }
  base: string
  q: string
  rawQ: string
  showAll: boolean
  originFilter: OriginFilter
  stateFilter: StateFilter
  rrppFilter: string | null
  filtering: boolean
  counts: EventDashboard['tickets'] | null
  link: (changes: Partial<Filters>) => string
}

/** Todos los QR de la fecha: compras, cortesías, invitados y pases de RRPP, y entradas canjeadas. */
async function Tickets({ event, base, q, rawQ, showAll, originFilter, stateFilter, rrppFilter, filtering, counts, link }: TicketsProps) {
  const supabase = await createClient()
  let ticketsQuery = supabase
    .from('tickets')
    .select(
      'id, code, holder_name, holder_email, holder_phone, status, kind, order_id, rrpp_id, used_at, ticket_types(name), issuer:profiles!tickets_issued_by_fkey(full_name), rrpp:profiles!tickets_rrpp_id_fkey(full_name)',
    )
    .eq('event_id', event.id)
    .order('created_at', { ascending: false })
    .limit(TICKETS_LIMIT)
  if (q) ticketsQuery = ticketsQuery.or(`holder_name.ilike.%${q}%,holder_email.ilike.%${q}%,holder_phone.ilike.%${q}%`)
  if (rrppFilter) ticketsQuery = ticketsQuery.eq('rrpp_id', rrppFilter)
  if (originFilter === 'compras') ticketsQuery = ticketsQuery.not('order_id', 'is', null)
  else if (originFilter === 'organizadores') ticketsQuery = ticketsQuery.is('order_id', null).eq('kind', 'invitacion').is('rrpp_id', null)
  else if (originFilter === 'rrpp') ticketsQuery = ticketsQuery.eq('kind', 'invitacion').not('rrpp_id', 'is', null)
  else if (originFilter === 'pases') ticketsQuery = ticketsQuery.eq('kind', 'rrpp')
  else if (originFilter === 'canjeadas') ticketsQuery = ticketsQuery.eq('kind', 'premio')
  if (stateFilter !== 'todos') ticketsQuery = ticketsQuery.eq('status', stateFilter)

  const [{ data: tickets }, origin, rrppProfile] = await Promise.all([
    ticketsQuery,
    getOrigin(),
    rrppFilter ? supabase.from('profiles').select('full_name, email').eq('id', rrppFilter).maybeSingle() : Promise.resolve(null),
  ])
  const rows = tickets ?? []
  const when = `${formatShortDay(event.starts_at)} ${formatTime(event.starts_at)} h`
  const rrppName = rrppProfile?.data?.full_name || rrppProfile?.data?.email || 'un RRPP'

  return (
    <section className="pn-panel is-flush" aria-labelledby="h-qr">
      <div className="pn-panel-head">
        <h2 id="h-qr" className="pn-panel-title">QR emitidos</h2>
        {counts && (
          <ul className="fe-counts" aria-label="Por estado">
            {(['valido', 'usado', 'anulado'] as const).map((s) => (
              <li key={s}>
                <Link
                  href={link({ vista: 'qr', estado: stateFilter === s ? null : s })}
                  aria-current={stateFilter === s ? 'true' : undefined}
                  scroll={false}
                >
                  {STATES[s]} <span className="pn-num">{s === 'valido' ? counts.valid : s === 'usado' ? counts.used : counts.void}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Form action={base} className="fe-filters" role="search" aria-label="Buscar QR">
        <input type="hidden" name="vista" value="qr" />
        {showAll && <input type="hidden" name="ver" value="todos" />}
        {rrppFilter && <input type="hidden" name="rrpp" value={rrppFilter} />}
        <label className="pn-field fe-filter-grow">
          <span>Buscar</span>
          <input name="q" type="search" placeholder="Nombre, email o celular" defaultValue={rawQ} maxLength={60} />
        </label>
        <label className="pn-field">
          <span>Origen</span>
          <select name="origen" defaultValue={originFilter}>
            {Object.entries(ORIGINS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="pn-field">
          <span>Estado</span>
          <select name="estado" defaultValue={stateFilter}>
            {Object.entries(STATES).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="pn-btn is-secondary">Filtrar</button>
      </Form>

      {rrppFilter && (
        <p className="fe-filter-note">
          Mostrando los QR de {rrppName}.{' '}
          <Link href={link({ rrpp: null })} className="pn-link" scroll={false}>Ver todos</Link>
        </p>
      )}

      {rows.length === 0 ? (
        filtering ? (
          <div className="pn-empty">
            <p>No hay QR con ese filtro: probá con otro o mirá todos.</p>
            <Link href={link({ q: null, origen: null, estado: null, rrpp: null })} className="pn-btn is-secondary is-sm" scroll={false}>
              Ver todos
            </Link>
          </div>
        ) : (
          <div className="pn-empty">
            <p>Todavía no hay QR para esta fecha: enviá la primera cortesía o esperá las compras de la web.</p>
            <Link href={`/panel/eventos/${event.id}/cortesias`} className="pn-btn is-sm">Enviar cortesías</Link>
          </div>
        )
      ) : (
        <div className="pn-table-wrap">
          <table className="pn-table is-stack">
            <thead>
              <tr>
                <th scope="col">Titular</th>
                <th scope="col">Sector</th>
                <th scope="col">Origen</th>
                <th scope="col">Emitido por</th>
                <th scope="col">Estado</th>
                <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const from = ticketOrigin(t)
                // El invitado de un RRPP cuenta para el RRPP; el pase y la cortesía, para quien lo emitió.
                // Una compra o un canje los hizo la misma persona.
                const issuer = from === 'compra' || from === 'premio' ? null : from === 'rrpp' ? t.rrpp?.full_name : t.issuer?.full_name
                const name = t.holder_name || 'Sin nombre'
                const valid = t.status === 'valido'
                const url = `${origin}/qr/${t.code}`
                const status = TICKET_STATUS[t.status]
                return (
                  <tr key={t.id} className={t.status === 'anulado' ? 'fe-row-void' : undefined}>
                    <td>
                      <span className="fe-strong">{name}</span>
                      {t.holder_email && <span className="pn-cell-sub">{t.holder_email}</span>}
                      {t.holder_phone && <span className="pn-cell-sub">{t.holder_phone}</span>}
                    </td>
                    <td data-label="Sector">{t.ticket_types?.name ?? <span className="pn-muted">Sin sector</span>}</td>
                    <td data-label="Origen">{ORIGIN_LABEL[from]}</td>
                    <td data-label="Emitido por">{issuer || <span className="pn-muted">—</span>}</td>
                    <td data-label="Estado">
                      <span className={`pn-chip ${status.chip}`}>{status.label}</span>
                      {t.status === 'usado' && t.used_at && <span className="pn-cell-sub">Entró a las {formatTime(t.used_at)}</span>}
                    </td>
                    <td className="fe-actions-cell">
                      {valid && (
                        <div className="fe-row-actions">
                          <a href={url} target="_blank" rel="noopener noreferrer" className="pn-btn is-ghost is-sm">Ver QR</a>
                          {(from === 'organizador' || from === 'rrpp') && (
                            <a
                              href={whatsappLink(t.holder_phone, invitationMessage({ holderName: name, eventName: event.name, when, url }))}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pn-btn is-ghost is-sm"
                            >
                              WhatsApp
                            </a>
                          )}
                          <ActionForm action={voidTicket} success="QR anulado">
                            <input type="hidden" name="ticketId" value={t.id} />
                            <input type="hidden" name="eventId" value={event.id} />
                            <ConfirmSubmit
                              message={voidMessage(from, name)}
                              className="pn-btn is-danger is-sm"
                            >
                              Anular
                            </ConfirmSubmit>
                          </ActionForm>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === TICKETS_LIMIT && (
        <p className="fe-panel-foot">Se muestran los últimos {TICKETS_LIMIT}. Buscá para encontrar uno en particular.</p>
      )}
    </section>
  )
}
