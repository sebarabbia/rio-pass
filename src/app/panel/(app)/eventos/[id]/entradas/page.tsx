import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { getEventDashboard } from '@/lib/dashboard'
import { sameSector, sectorSuggestions } from '@/lib/event-defaults'
import { formatMoney, formatShortDay, formatTime, toLocalDateTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { hasExpired, paymentsStatus } from '@/lib/sales'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { moveTicketType, setTicketTypeActive } from './actions'
import { NewSector } from './NewSector'
import { SectorForm, type SectorValues } from './SectorForm'

export const metadata: Metadata = { title: 'Sectores' }

type Props = PageProps<'/panel/eventos/[id]/entradas'>

const UUID_RE = /^[0-9a-f-]{36}$/

type TicketType = {
  id: string
  name: string
  description: string | null
  price: number
  quantity: number | null
  sales_start_at: string | null
  sales_end_at: string | null
}

/** Precio guardado tal como se escribe en el campo ("5.000"); vacío si es gratis. */
function priceInput(price: number) {
  return Number(price) ? formatMoney(price).replace(/[^\d.,]/g, '') : ''
}

function priceLabel(price: number) {
  return Number(price) ? formatMoney(price) : 'Gratis'
}

function initialValues(t: TicketType): SectorValues {
  return {
    name: t.name,
    description: t.description ?? '',
    price: priceInput(t.price),
    quantity: t.quantity === null ? '' : String(t.quantity),
    salesStart: toLocalDateTime(t.sales_start_at),
    salesEnd: toLocalDateTime(t.sales_end_at),
  }
}

/** "10 de 300 vendidas" */
function soldLabel(sold: number, quantity: number | null) {
  const one = (quantity ?? sold) === 1
  return quantity === null ? `${sold} ${one ? 'vendida' : 'vendidas'}, sin tope` : `${sold} de ${quantity} ${one ? 'vendida' : 'vendidas'}`
}

function at(iso: string) {
  return `${formatShortDay(iso)} a las ${formatTime(iso)}`
}

/** Hasta cuándo se vende o por qué todavía no, en una línea. */
function saleNote(t: TicketType, eventStatus: string, onSale: boolean) {
  if (onSale) return t.sales_end_at ? `Se vende hasta el ${at(t.sales_end_at)}` : null
  if (!(Number(t.price) > 0)) return 'Sin precio no se vende en la web.'
  if (eventStatus !== 'publicado') return 'Se vende cuando la fecha esté publicada'
  if (t.sales_start_at && !hasExpired(t.sales_start_at)) return `Empieza el ${at(t.sales_start_at)}`
  return 'La venta ya cerró'
}

export default function EntradasPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando sectores…" />}>
      <Entradas {...props} />
    </Suspense>
  )
}

async function Entradas({ params }: Props) {
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}/entradas`)

  const supabase = await createClient()
  const [{ data: event }, { data: types }, { data: summary }, dash, { data: used }] = await Promise.all([
    supabase.from('events').select('id, status').eq('id', id).maybeSingle(),
    supabase
      .from('ticket_types')
      .select('id, name, description, price, quantity, sales_start_at, sales_end_at, is_active')
      .eq('event_id', id)
      .order('sort_order')
      .order('name'),
    supabase.rpc('event_sales_summary', { _event_id: id }),
    // Solo para los QR por sector (compras, cortesías, invitados y pases, sin anulados).
    getEventDashboard(id).catch(() => null),
    // Sectores de las últimas fechas, para ofrecerlos con un toque.
    supabase.from('ticket_types').select('name').neq('event_id', id).order('created_at', { ascending: false }).limit(200),
  ])
  if (!event) notFound()

  const stats = new Map((summary ?? []).map((s) => [s.ticket_type_id, s]))
  const issuedOf = new Map(
    (dash?.by_sector ?? []).map((s) => [s.ticket_type_id, s.compra + s.organizador + s.rrpp + s.pase]),
  )
  const issued = (typeId: string) => (dash ? (issuedOf.get(typeId) ?? 0) : null)
  const all = types ?? []
  const active = all.filter((t) => t.is_active)
  const inactive = all.filter((t) => !t.is_active)
  // Los desactivados tampoco se ofrecen: se reactivan desde su lista.
  const suggestions = sectorSuggestions((used ?? []).map((t) => t.name)).filter((name) => !all.some((t) => sameSector(t.name, name)))

  return (
    <>
      <Suspense fallback={null}>
        <MercadoPagoStatus />
      </Suspense>

      <section className="fe-section" aria-labelledby="h-sectores">
        <NewSector eventId={event.id} suggestions={suggestions} startOpen={active.length === 0} />

        {active.length > 0 && (
          <ol className="fe-sectors">
            {active.map((t, index) => {
              const s = stats.get(t.id)
              const sold = s?.sold ?? 0
              const reserved = s?.reserved ?? 0
              const onSale = s?.on_sale ?? false
              const left = t.quantity === null ? null : Math.max(0, t.quantity - sold - reserved)
              const soldOut = left === 0 && t.quantity !== null && t.quantity > 0
              const note = saleNote(t, event.status, onSale)
              const pct = (n: number) => (t.quantity ? Math.min(100, (n / t.quantity) * 100) : 0)
              return (
                <li key={t.id} className="pn-panel fe-sector">
                  <div className="fe-sector-head">
                    <div className="fe-sector-title">
                      <h3 className="fe-sector-name">{t.name}</h3>
                      <span className="fe-sector-price">{priceLabel(t.price)}</span>
                      {soldOut ? (
                        <span className="pn-chip is-bad">Agotado</span>
                      ) : (
                        <span className={`pn-chip${onSale ? ' is-ok' : ''}`}>{onSale ? 'A la venta' : 'Sin venta'}</span>
                      )}
                    </div>
                    {active.length > 1 && (
                      <div className="fe-sector-tools">
                        <ActionForm action={moveTicketType} success="Orden guardado">
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="eventId" value={event.id} />
                          <input type="hidden" name="direction" value="up" />
                          <button type="submit" className="pn-btn is-ghost is-sm fe-icon-btn" disabled={index === 0} aria-label={`Subir ${t.name}`} title="Subir">
                            <Chevron up />
                          </button>
                        </ActionForm>
                        <ActionForm action={moveTicketType} success="Orden guardado">
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="eventId" value={event.id} />
                          <input type="hidden" name="direction" value="down" />
                          <button
                            type="submit"
                            className="pn-btn is-ghost is-sm fe-icon-btn"
                            disabled={index === active.length - 1}
                            aria-label={`Bajar ${t.name}`}
                            title="Bajar"
                          >
                            <Chevron />
                          </button>
                        </ActionForm>
                      </div>
                    )}
                  </div>
                  {note && <p className="pn-muted pn-small">{note}</p>}

                  {/* Uno que no se vende en la web no tiene ventas para mostrar. */}
                  {(Number(t.price) > 0 || sold > 0 || t.quantity !== null) && (
                    <div className="fe-meter-wrap">
                      {t.quantity !== null && t.quantity > 0 && (
                        <div className="fe-meter" aria-hidden="true">
                          <span className="is-sold" style={{ width: `${pct(sold)}%` }} />
                          <span className="is-reserved" style={{ width: `${Math.min(pct(reserved), 100 - pct(sold))}%` }} />
                        </div>
                      )}
                      <p className="fe-sector-sold pn-num">
                        <span>
                          <strong>{soldLabel(sold, t.quantity)}</strong>
                          {reserved > 0 && <span className="pn-muted"> · {reserved} {reserved === 1 ? 'reservada' : 'reservadas'} ahora</span>}
                        </span>
                        <strong>{formatMoney(s?.revenue ?? 0)}</strong>
                      </p>
                    </div>
                  )}

                  {/* Sin `open`: al guardar o con un error, React no lo toca y queda como estaba. */}
                  <details className="gn-disclosure fe-sector-edit">
                    <summary>
                      <span className="gn-disclosure-title">
                        Editar<span className="fe-sr"> {t.name}</span>
                      </span>
                    </summary>
                    <SectorForm eventId={event.id} id={t.id} initial={initialValues(t)} />
                    {active.length > 1 && (
                      <ActionForm action={setTicketTypeActive} success="Sector desactivado" className="fe-sector-off">
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="active" value="0" />
                        <ConfirmSubmit
                          message={`¿Desactivar ${t.name}? Deja de venderse y de ofrecerse para cortesías. Los QR que ya se emitieron siguen valiendo.`}
                          className="pn-btn is-ghost is-sm"
                        >
                          Desactivar sector
                        </ConfirmSubmit>
                      </ActionForm>
                    )}
                  </details>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      {inactive.length > 0 && (
        <section className="pn-panel is-flush" aria-labelledby="h-desactivados">
          <div className="pn-panel-head">
            <h2 id="h-desactivados" className="pn-panel-title">Sectores desactivados</h2>
            <p className="pn-panel-note">Sus QR siguen valiendo.</p>
          </div>
          <div className="pn-table-wrap">
            <table className="pn-table is-stack">
              <thead>
                <tr>
                  <th scope="col">Sector</th>
                  <th scope="col" className="is-num">Precio</th>
                  <th scope="col" className="is-num">QR emitidos</th>
                  <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {inactive.map((t) => (
                  <tr key={t.id}>
                    <td className="fe-strong">{t.name}</td>
                    <td className="is-num" data-label="Precio">{priceLabel(t.price)}</td>
                    <td className="is-num" data-label="QR emitidos">{issued(t.id) ?? '—'}</td>
                    <td className="is-tight">
                      <ActionForm action={setTicketTypeActive} success="Sector reactivado">
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="active" value="1" />
                        <button type="submit" className="pn-btn is-secondary is-sm">Reactivar</button>
                      </ActionForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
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

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={up ? 'M3.5 10 8 5.5 12.5 10' : 'M3.5 6 8 10.5 12.5 6'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
