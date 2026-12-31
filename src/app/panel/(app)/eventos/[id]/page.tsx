import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { freeQrUsed, getEventDashboard, type EventDashboard, type OriginCounts } from '@/lib/dashboard'
import { formatMoney } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../_components/PanelLoading'
import { BarList, hasDrawnMarker, type BarRow } from '../../../_components/charts/BarList'
import { ColumnChart, type Column } from '../../../_components/charts/ColumnChart'
import { dayBins, formatCount, formatShare, plural, slotBins, sum } from '../../../_components/charts/format'
import { Legend } from '../../../_components/charts/Legend'
import { SegmentedBar, type Segment } from '../../../_components/charts/SegmentedBar'
import { DAY_ORIGINS, ORIGIN_LABEL, ORIGINS } from '../../../_components/charts/series'
import { TableView } from '../../../_components/charts/TableView'
import type { TipRow } from '../../../_components/charts/tip'
import { DoorPhones } from './DoorPhones'
import { LIVE_FN, type Live } from './live'
import { LiveNumbers } from './LiveNumbers'

export const metadata: Metadata = { title: 'Resumen' }

type Props = PageProps<'/panel/eventos/[id]'>
type Dash = { dash: EventDashboard }
type DashBase = Dash & { base: string }

const UUID_RE = /^[0-9a-f-]{36}$/

// Resumen de una fecha: durante la noche, la puerta en vivo arriba de todo; después la plata y las vendidas; después de dónde salieron los QR, la puerta y los RRPP.
// El encabezado (nombre, estado) y las pestañas los pone el layout de la fecha.
export default function EventSummaryPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando el resumen…" />}>
      <Summary {...props} />
    </Suspense>
  )
}

async function Summary({ params }: Props) {
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}`)

  const supabase = await createClient()
  // Si los números en vivo fallan acá, los pide el navegador.
  const [dash, { data }] = await Promise.all([getEventDashboard(id), supabase.rpc(LIVE_FN, { _event_id: id })])
  if (!dash) notFound()
  const live = data as Live | null

  const base = `/panel/eventos/${id}`
  // El QR de cada RRPP está desde que se publica la fecha: solo con esos, todavía no hay nada que contar.
  const empty = dash.tickets.issued === dash.by_origin.pase
  // Sin QR igual puede haber algo que contar (p. ej. lecturas rechazadas en la puerta).
  const moved = dash.revenue.orders > 0 || dash.door.allowed > 0 || dash.door.rejected > 0 || hasRewards(dash)

  return (
    <>
      <LiveNumbers eventId={id} startsAt={dash.starts_at} endsAt={dash.ends_at} initial={live} tables />
      {(!empty || moved) && <Figures dash={dash} live={!!live?.live} />}
      <Hero dash={dash} base={base} />
      {!empty && (
        <>
          <div className="pn-cols">
            <ByDay dash={dash} />
            <BySector dash={dash} />
            <Door dash={dash} />
            <Revenue dash={dash} />
          </div>
          <TopRrpp dash={dash} base={base} />
          <Suspense fallback={null}>
            <DoorPhones eventId={id} />
          </Suspense>
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------- QR emitidos y de dónde salieron

function Hero({ dash, base }: DashBase) {
  const { issued, void: voided } = dash.tickets
  const capacity = dash.capacity !== null && dash.capacity > 0 ? dash.capacity : null
  const parts: Segment[] = ORIGINS.map((o) => ({ key: o, name: ORIGIN_LABEL[o], value: dash.by_origin[o] }))
  if (capacity !== null) parts.push({ key: 'libre', name: 'Lugares libres', value: Math.max(0, capacity - issued) })
  const shown = parts.filter((p) => p.value > 0)
  const shareOf = capacity !== null ? 'De la capacidad' : 'De los QR emitidos'

  return (
    <section className="pn-panel pn-rs-hero" aria-labelledby="rs-emitidos">
      <div className="pn-rs-hero-fig">
        <h2 id="rs-emitidos" className="pn-rs-hero-label">QR emitidos</h2>
        <p className="pn-rs-hero-value">{formatCount(issued)}</p>
        {capacity !== null && (
          <div className="pn-rs-hero-sub">
            <span>de {formatCount(capacity)} lugares</span>
            {issued > capacity && <span className="pn-chip is-warn">Pasaste la capacidad</span>}
          </div>
        )}
        {voided > 0 && <p className="pn-small pn-muted">Sin contar {plural(voided, 'QR anulado', 'QR anulados')}.</p>}
      </div>

      {issued === dash.by_origin.pase ? (
        <div className="pn-empty">
          <p>{issued === 0 ? 'Todavía no hay QR para esta fecha.' : 'Por ahora, solo los QR propios de los RRPP.'}</p>
          <div className="pn-actions">
            <Link href={`${base}/entradas`} className="pn-btn is-sm">Poner entradas a la venta</Link>
            <Link href={`${base}/cortesias`} className="pn-btn is-secondary is-sm">Enviar cortesías</Link>
            <Link href={`${base}/cortesias#rrpp`} className="pn-btn is-secondary is-sm">Sumar RRPP</Link>
          </div>
        </div>
      ) : (
        <>
          <SegmentedBar label="QR emitidos por origen" segments={shown} shareOf={shareOf} />
          <Legend items={shown.map((p) => ({ key: p.key, label: p.name, value: formatCount(p.value) }))} />
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Los números que importan

function hasRewards({ rewards }: EventDashboard) {
  return rewards.redeemed > 0 || rewards.delivered > 0
}

/** Con la puerta en vivo arriba, acá no se repiten sus números (estos quedan fijos desde que se abrió la página). */
function Figures({ dash, live }: Dash & { live: boolean }) {
  const { issued } = dash.tickets
  const { allowed, rejected } = dash.door
  const reads = allowed + rejected
  const items = [
    { key: 'recaudado', label: 'Recaudado', value: formatMoney(dash.revenue.total), sub: plural(dash.revenue.orders, 'compra', 'compras') + (dash.revenue.fee > 0 ? ` · ${formatMoney(dash.revenue.fee)} de cargo por servicio` : '') },
    { key: 'vendidas', label: 'Vendidas', value: formatCount(dash.by_origin.compra), sub: null },
  ]
  if (!live) {
    items.push({
      key: 'ingresaron',
      label: 'Ingresaron',
      value: formatCount(allowed),
      sub: issued > 0 ? `de ${formatCount(issued)} (${formatShare(allowed, issued)})` : null,
    })
  }
  if (!live && rejected > 0) items.push({ key: 'rechazos', label: 'Rechazos en la puerta', value: formatCount(rejected), sub: `de ${plural(reads, 'lectura', 'lecturas')}` })
  if (!live && dash.door.late > 0) items.push({ key: 'multas', label: 'Multas por llegar tarde', value: formatMoney(dash.door.late_total), sub: plural(dash.door.late, 'persona', 'personas') })
  if (!live && hasRewards(dash)) {
    const { redeemed, delivered } = dash.rewards
    items.push({
      key: 'premios',
      label: 'Premios entregados',
      value: formatCount(delivered),
      // No es un "X de Y": los canjes de la fecha incluyen entradas libres, que no se entregan, y no
      // incluyen cajas sorpresa, que no son de una fecha aunque su premio se retire esa noche.
      sub: redeemed > 0 ? `${plural(redeemed, 'canje', 'canjes')} para esta fecha` : null,
    })
  }

  return (
    <section className="pn-panel is-flush pn-rs-figs-panel" aria-label="Números de la fecha">
      <dl className="pn-rs-figs">
        {items.map((item) => (
          <div key={item.key} className="pn-rs-fig">
            <dt>{item.label}</dt>
            <dd className="pn-rs-fig-value">{item.value}</dd>
            {item.sub && <dd className="pn-rs-fig-sub">{item.sub}</dd>}
          </div>
        ))}
      </dl>
    </section>
  )
}

// ---------------------------------------------------------------- QR por día

function ByDay({ dash }: Dash) {
  const { weekly, bins } = dayBins(dash.by_day)
  if (bins.length < 2) return null // una sola columna no muestra nada que no esté arriba
  const columns: Column[] = bins.map((bin) => ({
    key: bin.key,
    label: bin.label,
    title: bin.title,
    parts: DAY_ORIGINS.map((o) => ({ key: o, value: sum(bin.rows.map((row) => row[o])) })),
  }))
  const present = DAY_ORIGINS.filter((o) => dash.by_day.some((row) => row[o] > 0))
  const names = Object.fromEntries(DAY_ORIGINS.map((o) => [o, ORIGIN_LABEL[o]]))
  const tableRows = columns
    .map((c) => ({ c, total: sum(c.parts.map((p) => p.value)) }))
    .filter(({ total }) => total > 0)
    .map(({ c, total }) => ({ key: c.key, cells: [c.title, ...c.parts.map((p) => formatCount(p.value)), formatCount(total)] }))

  return (
    <section className="pn-panel" aria-labelledby="rs-dia">
      <div className="pn-panel-head">
        <h2 id="rs-dia" className="pn-panel-title">QR emitidos por día</h2>
        {weekly && <p className="pn-panel-note">Por semana</p>}
      </div>
      <Legend items={present.map((o) => ({ key: o, label: ORIGIN_LABEL[o] }))} />
      <ColumnChart label={weekly ? 'QR emitidos por semana, por origen' : 'QR emitidos por día, por origen'} columns={columns} names={names} />
      <TableView
        caption={weekly ? 'QR emitidos por semana' : 'QR emitidos por día'}
        head={[weekly ? 'Semana' : 'Día', ...DAY_ORIGINS.map((o) => ORIGIN_LABEL[o]), 'Total']}
        rows={tableRows}
      />
      {dash.by_origin.pase > 0 && <p className="pn-rs-foot">No incluye los pases de RRPP.</p>}
    </section>
  )
}

// ---------------------------------------------------------------- Por sector

type SectorLine = OriginCounts & { key: string; name: string; active: boolean; quantity: number | null; used: number }

function BySector({ dash }: Dash) {
  const sectors: SectorLine[] = dash.by_sector.map((s) => ({ ...s, key: s.ticket_type_id }))
  // Los QR sin sector (cortesías y pases sueltos) van en una fila aparte.
  const loose = Object.fromEntries(
    ORIGINS.map((o) => [o, Math.max(0, dash.by_origin[o] - sum(dash.by_sector.map((s) => s[o])))]),
  ) as OriginCounts
  if (sum(ORIGINS.map((o) => loose[o])) > 0) {
    sectors.push({
      ...loose,
      key: 'sin-sector',
      name: 'Sin ticket',
      active: true,
      quantity: null,
      used: Math.max(0, dash.tickets.used - sum(dash.by_sector.map((s) => s.used))),
    })
  }

  const rows: BarRow[] = sectors.map((s) => {
    const total = sum(ORIGINS.map((o) => s[o]))
    const tip: TipRow[] = ORIGINS.filter((o) => s[o] > 0).map((o) => [ORIGIN_LABEL[o], formatCount(s[o]), o])
    tip.push(['Total', formatCount(total)], ['Ya entraron', formatCount(s.used)])
    if (s.quantity !== null) tip.push(['Cupo de venta', formatCount(s.quantity)])
    return {
      key: s.key,
      name: s.name,
      badge: s.active ? undefined : 'Quitado',
      figure: plural(total, 'QR', 'QR'),
      note:
        s.quantity === null
          ? undefined
          : s.quantity === 0
            ? 'Sin venta online'
            : `${formatCount(s.compra)} de ${formatCount(s.quantity)} vendidas`,
      parts: ORIGINS.map((o) => ({ key: o, value: s[o] })),
      marker: s.quantity,
      tip: { t: s.name, r: tip },
    }
  })

  return (
    <section className="pn-panel" aria-labelledby="rs-sector">
      <div className="pn-panel-head">
        <h2 id="rs-sector" className="pn-panel-title">Por ticket</h2>
      </div>
      {rows.length === 0 ? (
        <p className="pn-muted">Esta fecha todavía no tiene tickets.</p>
      ) : (
        <>
          {/* Los colores son los de «QR emitidos», arriba: acá solo hace falta explicar la marca del cupo. */}
          {hasDrawnMarker(rows) && <Legend items={[{ key: 'cupo', label: 'Cupo de venta', tick: true }]} />}
          <BarList label="QR por ticket, por origen" rows={rows} />
          <TableView
            caption="QR por ticket"
            head={['Ticket', ...ORIGINS.map((o) => ORIGIN_LABEL[o]), 'Ya entraron', 'Cupo de venta']}
            rows={sectors.map((s) => ({
              key: s.key,
              cells: [
                s.active ? s.name : `${s.name} (quitado)`,
                ...ORIGINS.map((o) => formatCount(s[o])),
                formatCount(s.used),
                s.quantity === null ? 'Sin tope' : formatCount(s.quantity),
              ],
            }))}
          />
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Puerta

function Door({ dash }: Dash) {
  const { qr, nfc } = dash.door
  const { bins, points, outside } = slotBins(dash.entries_by_slot)
  if (bins.length < 2) return null // hasta que la noche arranca, alcanza con «Ingresaron»
  const columns: Column[] = bins.map((bin) => ({
    key: bin.key,
    label: bin.label,
    title: bin.title,
    parts: [{ key: 'entradas', value: bin.count }],
  }))
  // Las etiquetas se cuentan desde una hora en punto.
  const anchor = Math.max(0, bins.findIndex((bin) => bin.label.endsWith(':00')))

  return (
    <section className="pn-panel" aria-labelledby="rs-puerta">
      <div className="pn-panel-head">
        <h2 id="rs-puerta" className="pn-panel-title">Ingresos en la puerta</h2>
        <p className="pn-panel-note">Cada media hora</p>
      </div>
      <ColumnChart label="Ingresos en la puerta cada media hora" columns={columns} names={{ entradas: 'Ingresos' }} anchor={anchor} hourly />
      {outside > 0 && (
        <p className="pn-rs-foot">
          {plural(outside, 'ingreso', 'ingresos')} en otro horario (en la tabla).
        </p>
      )}
      {nfc > 0 && (
        <p className="pn-rs-foot">
          Entraron {formatCount(qr)} con QR y {formatCount(nfc)} con tarjeta.
        </p>
      )}
      <TableView
        caption="Ingresos en la puerta cada media hora"
        head={['Día', 'Horario', 'Ingresos']}
        numericFrom={2}
        rows={points.map((p) => ({ key: String(p.t), cells: [p.day, p.range, formatCount(p.count)] }))}
      />
    </section>
  )
}

// ---------------------------------------------------------------- Recaudación

function Revenue({ dash }: Dash) {
  const { weekly, bins } = dayBins(dash.revenue_by_day)
  if (dash.revenue.total <= 0 || bins.length < 2) return null
  const columns: Column[] = bins.map((bin) => ({
    key: bin.key,
    label: bin.label,
    title: bin.title,
    parts: [{ key: 'recaudado', value: sum(bin.rows.map((row) => row.amount)) }],
  }))

  return (
    <section className="pn-panel" aria-labelledby="rs-recaudacion">
      <div className="pn-panel-head">
        <h2 id="rs-recaudacion" className="pn-panel-title">{weekly ? 'Recaudación por semana' : 'Recaudación por día'}</h2>
      </div>
      <ColumnChart
        label={weekly ? 'Recaudación por semana' : 'Recaudación por día'}
        columns={columns}
        names={{ recaudado: 'Recaudado' }}
        formatValue={formatMoney}
        money
      />
    </section>
  )
}

// ---------------------------------------------------------------- RRPP

function TopRrpp({ dash, base }: DashBase) {
  const rows = dash.top_rrpp
  const cap = dash.rrpp_total_cap

  return (
    <section className="pn-panel is-flush" aria-labelledby="rs-rrpp">
      <div className="pn-panel-head">
        <div className="pn-rs-head-text">
          <h2 id="rs-rrpp" className="pn-panel-title">RRPP que más traen</h2>
          {cap !== null && (
            <p className="pn-panel-note">
              {formatCount(freeQrUsed(dash.by_origin))} de {formatCount(cap)} QR sin cargo
            </p>
          )}
        </div>
        {rows.length > 0 && (
          <Link href={`${base}/cortesias#rrpp`} className="pn-link pn-small">
            Ver todos los RRPP
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="pn-empty">
          <p>Los RRPP todavía no invitaron a nadie.</p>
          <Link href={`${base}/cortesias#rrpp`} className="pn-btn is-secondary is-sm">
            Ver los RRPP de la fecha
          </Link>
        </div>
      ) : (
        <div className="pn-table-wrap">
          <table className="pn-table">
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col" className="is-num">Invitados</th>
                <th scope="col" className="is-num">Ya entraron</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rrpp_id}>
                  <td>
                    <Link href={`${base}/vendidas?origen=rrpp&rrpp=${row.rrpp_id}`} className="pn-row-link">
                      {row.full_name}
                    </Link>
                  </td>
                  <td className="is-num">{formatCount(row.issued)}</td>
                  <td className="is-num">
                    {formatCount(row.used)} <span className="pn-rs-share">({formatShare(row.used, row.issued)})</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
