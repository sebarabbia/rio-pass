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
import { SectorForm, type SectorValues } from './SectorForm'

export const metadata: Metadata = { title: 'Entradas' }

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

function at(iso: string) {
  return `${formatShortDay(iso)} a las ${formatTime(iso)}`
}

/** Por qué un sector está (o no) a la venta, en una línea. */
function saleNote(t: TicketType, eventStatus: string, onSale: boolean) {
  if (onSale) return t.sales_end_at ? `Se vende hasta el ${at(t.sales_end_at)}` : 'Se vende hasta 4 h después de que empieza'
  if (!(Number(t.price) > 0)) return 'Sin precio: no se vende por la web, sirve para cortesías'
  if (eventStatus !== 'publicado') return 'Se vende cuando la fecha esté publicada'
  if (t.sales_start_at && !hasExpired(t.sales_start_at)) return `Empieza el ${at(t.sales_start_at)}`
  return 'La venta ya cerró'
}

export default function EntradasPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando entradas…" />}>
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
        <div className="fe-section-head">
          <div>
            <h2 id="h-sectores" className="fe-section-title">Sectores</h2>
            <p className="pn-muted pn-small">Cada sector es un tipo de entrada. Se muestran en este orden en la web y en las cortesías.</p>
          </div>
          <a href="#nuevo-sector" className="pn-btn is-secondary is-sm">Nuevo sector</a>
        </div>

        {active.length === 0 ? (
          <div className="pn-panel">
            <div className="pn-empty">
              <p>Esta fecha no tiene sectores activos: creá uno para venderlo o usarlo en las cortesías.</p>
              <a href="#nuevo-sector" className="pn-btn is-sm">Crear sector</a>
            </div>
          </div>
        ) : (
          <ol className="fe-sectors">
            {active.map((t, index) => {
              const s = stats.get(t.id)
              const sold = s?.sold ?? 0
              const reserved = s?.reserved ?? 0
              const onSale = s?.on_sale ?? false
              const left = t.quantity === null ? null : Math.max(0, t.quantity - sold - reserved)
              const soldOut = left === 0 && t.quantity !== null && t.quantity > 0
              const qr = issued(t.id)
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
                      {active.length > 1 && (
                        <ActionForm action={setTicketTypeActive} success="Sector desactivado">
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="eventId" value={event.id} />
                          <input type="hidden" name="active" value="0" />
                          <ConfirmSubmit
                            message={`¿Desactivar ${t.name}? Deja de venderse y de ofrecerse para cortesías. Los QR que ya se emitieron siguen valiendo.`}
                            className="pn-btn is-ghost is-sm"
                          >
                            Desactivar
                          </ConfirmSubmit>
                        </ActionForm>
                      )}
                    </div>
                  </div>
                  <p className="pn-muted pn-small">{saleNote(t, event.status, onSale)}</p>

                  <dl className="fe-figures">
                    <div>
                      <dt>Vendidas</dt>
                      <dd>{sold}</dd>
                    </div>
                    <div>
                      <dt>Reservadas ahora</dt>
                      <dd>{reserved}</dd>
                    </div>
                    <div>
                      <dt>Quedan</dt>
                      <dd>{left === null ? 'Sin tope' : left}</dd>
                    </div>
                    <div>
                      <dt>Recaudado</dt>
                      <dd>{formatMoney(s?.revenue ?? 0)}</dd>
                    </div>
                    <div>
                      <dt>QR en total</dt>
                      <dd>{qr ?? '—'}</dd>
                    </div>
                  </dl>
                  {t.quantity !== null && t.quantity > 0 && (
                    <div className="fe-meter-wrap">
                      <div className="fe-meter" aria-hidden="true">
                        <span className="is-sold" style={{ width: `${pct(sold)}%` }} />
                        <span className="is-reserved" style={{ width: `${Math.min(pct(reserved), 100 - pct(sold))}%` }} />
                      </div>
                      <p className="pn-small pn-muted pn-num">
                        {sold + reserved} de {t.quantity} del cupo online
                      </p>
                    </div>
                  )}

                  <SectorForm eventId={event.id} id={t.id} initial={initialValues(t)} />
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <section id="nuevo-sector" className="pn-panel" aria-labelledby="h-nuevo-sector">
        <div className="pn-panel-head">
          <h2 id="h-nuevo-sector" className="pn-panel-title">Nuevo sector</h2>
          <p className="pn-panel-note">Por ejemplo una preventa o una mesa VIP. Queda al final de la lista.</p>
        </div>
        <SectorForm eventId={event.id} suggestions={suggestions} />
      </section>

      {inactive.length > 0 && (
        <section className="pn-panel is-flush" aria-labelledby="h-desactivados">
          <div className="pn-panel-head">
            <h2 id="h-desactivados" className="pn-panel-title">Sectores desactivados</h2>
            <p className="pn-panel-note">No se venden ni se ofrecen para cortesías. Sus QR siguen valiendo.</p>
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

/** Estado de la conexión con Mercado Pago (se consulta a la función "pagos"). */
async function MercadoPagoStatus() {
  const supabase = await createClient()
  const mp = await paymentsStatus(supabase)
  if (!mp.ok && mp.error === 'mp_error') {
    return (
      <p className="pn-notice" role="status">
        Mercado Pago no respondió o rechazó el Access Token. Si sigue así en unos minutos, volvé a copiarlo en Supabase.
      </p>
    )
  }
  if (mp.ok && mp.configured) {
    if (mp.test_mode && mp.test_token === false) {
      return (
        <p className="pn-notice" role="status">
          Mercado Pago está en modo prueba, pero el Access Token cargado es el de producción: un pago con tarjeta real se
          cobraría. Para probar, cargá en Supabase el Access Token de prueba.
        </p>
      )
    }
    return mp.test_mode ? (
      <p className="pn-notice">Mercado Pago está en modo prueba: solo pueden comprar los organizadores y los pagos no son reales. El Access Token de prueba funciona.</p>
    ) : (
      <p className="pn-notice is-ok">Mercado Pago está conectado: la web cobra las entradas.</p>
    )
  }
  return (
    <div className="pn-notice fe-notice" role="status">
      <strong>Falta conectar Mercado Pago.</strong>
      <p>
        Podés dejar los precios cargados, pero hasta que se configuren las credenciales la web no deja comprar. Los pasos
        están en la guía MERCADO-PAGO.md del proyecto.
      </p>
    </div>
  )
}

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={up ? 'M3.5 10 8 5.5 12.5 10' : 'M3.5 6 8 10.5 12.5 6'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
