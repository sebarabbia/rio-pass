import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { freeQrUsed, getEventDashboard, type EventDashboard, type OriginCounts } from '@/lib/dashboard'
import { formatMoney } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { PanelLoading } from '../../../_components/PanelLoading'
import { BarList, hasDrawnMarker, type BarRow } from '../../../_components/charts/BarList'
import { ColumnChart, type Column } from '../../../_components/charts/ColumnChart'
import { dayBins, formatCount, formatShare, plural, slotBins, sum } from '../../../_components/charts/format'
import { Legend } from '../../../_components/charts/Legend'
import { SegmentedBar, type Segment } from '../../../_components/charts/SegmentedBar'
import { DAY_ORIGINS, ORIGIN_LABEL, ORIGINS } from '../../../_components/charts/series'
import { TableView } from '../../../_components/charts/TableView'
import type { TipRow } from '../../../_components/charts/tip'

export const metadata: Metadata = { title: 'Resumen' }

type Props = PageProps<'/panel/eventos/[id]'>
type Dash = { dash: EventDashboard }
type DashBase = Dash & { base: string }

const UUID_RE = /^[0-9a-f-]{36}$/

// Resumen de una fecha: cuántos QR hay y de dónde salieron, ventas, puerta y RRPP.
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

  const dash = await getEventDashboard(id)
  if (!dash) notFound()

  const base = `/panel/eventos/${id}`
  const empty = dash.tickets.issued === 0
  // Sin QR igual puede haber algo que contar (p. ej. lecturas rechazadas en la puerta).
  const moved = dash.revenue.orders > 0 || dash.door.allowed > 0 || dash.door.rejected > 0 || hasRewards(dash)

  return (
    <>
      <Hero dash={dash} base={base} />
      {(!empty || moved) && <Figures dash={dash} />}
      {!empty && (
        <>
          <div className="pn-cols">
            <ByDay dash={dash} />
            <BySector dash={dash} />
            <Door dash={dash} />
            {dash.revenue.total > 0 && <Revenue dash={dash} />}
          </div>
          <TopRrpp dash={dash} base={base} />
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Cifra principal

function Hero({ dash, base }: DashBase) {
  const { issued, void: voided } = dash.tickets
  const capacity = dash.capacity !== null && dash.capacity > 0 ? dash.capacity : null
  const parts: Segment[] = ORIGINS.map((o) => ({ key: o, name: ORIGIN_LABEL[o], value: dash.by_origin[o] }))
  if (capacity !== null) parts.push({ key: 'libre', name: 'Lugares libres', value: Math.max(0, capacity - issued) })
  const shown = parts.filter((p) => p.value > 0)
  const whole = sum(parts.map((p) => p.value))
  const shareOf = capacity !== null ? 'De la capacidad' : 'De los QR emitidos'

  return (
    <section className="pn-panel pn-rs-hero" aria-labelledby="rs-emitidos">
      <div className="pn-rs-hero-fig">
        <h2 id="rs-emitidos" className="pn-rs-hero-label">QR emitidos</h2>
        <p className="pn-rs-hero-value">{formatCount(issued)}</p>
        <div className="pn-rs-hero-sub">
          <span>{capacity !== null ? `de ${formatCount(capacity)} lugares` : 'sin tope de capacidad'}</span>
          {capacity !== null && issued > capacity && <span className="pn-chip is-warn">Pasaste la capacidad</span>}
        </div>
        {voided > 0 && <p className="pn-small pn-muted">Sin contar {plural(voided, 'QR anulado', 'QR anulados')}.</p>}
      </div>

      {issued === 0 ? (
        <div className="pn-empty">
          <p>Todavía no hay QR para esta fecha: mandá cortesías, sumá RRPP o poné entradas a la venta.</p>
          <div className="pn-actions">
            <Link href={`${base}/cortesias`} className="pn-btn is-sm">Enviar cortesías</Link>
            <Link href={`${base}/rrpp`} className="pn-btn is-secondary is-sm">Sumar RRPP</Link>
            <Link href={`${base}/entradas`} className="pn-btn is-secondary is-sm">Poner entradas a la venta</Link>
          </div>
        </div>
      ) : (
        <>
          <SegmentedBar label="QR emitidos por origen" segments={shown} shareOf={shareOf} />
          <Legend items={shown.map((p) => ({ key: p.key, label: p.name, value: formatCount(p.value) }))} />
          <TableView
            caption="QR emitidos por origen"
            head={['Origen', 'QR', shareOf]}
            rows={parts.map((p) => ({ key: p.key, cells: [p.name, formatCount(p.value), formatShare(p.value, whole)] }))}
          />
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Cifras secundarias

function hasRewards({ rewards }: EventDashboard) {
  return rewards.redeemed > 0 || rewards.delivered > 0
}

function Figures({ dash }: Dash) {
  const { issued } = dash.tickets
  const { allowed, rejected } = dash.door
  const reads = allowed + rejected
  const sold = dash.by_origin.compra
  const items = [
    { key: 'vendidas', label: 'Vendidas', value: formatCount(sold), sub: issued > 0 ? `${formatShare(sold, issued)} de los QR` : null },
    { key: 'recaudado', label: 'Recaudado', value: formatMoney(dash.revenue.total), sub: plural(dash.revenue.orders, 'compra', 'compras') },
    {
      key: 'ingresaron',
      label: 'Ingresaron',
      value: formatCount(allowed),
      sub: issued > 0 ? `de ${formatCount(issued)} (${formatShare(allowed, issued)})` : null,
    },
    {
      key: 'rechazos',
      label: 'Rechazos en la puerta',
      value: formatCount(rejected),
      sub: reads > 0 ? `de ${plural(reads, 'lectura', 'lecturas')}` : 'Sin lecturas todavía',
    },
  ]
  if (hasRewards(dash)) {
    const { redeemed, delivered } = dash.rewards
    items.push({
      key: 'premios',
      label: 'Premios entregados',
      value: formatCount(delivered),
      // No es un "X de Y": los canjes de la fecha incluyen entradas libres, que no se entregan, y no
      // incluyen cajas sorpresa, que no son de una fecha aunque su premio se retire esa noche.
      sub: redeemed > 0 ? `${plural(redeemed, 'canje', 'canjes')} para esta fecha, con entradas libres y sin cajas sorpresa` : null,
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
      {present.length === 0 ? (
        <p className="pn-muted">Todavía no hay compras, cortesías, invitados de RRPP ni entradas canjeadas.</p>
      ) : (
        <>
          <Legend items={present.map((o) => ({ key: o, label: ORIGIN_LABEL[o] }))} />
          <ColumnChart label={weekly ? 'QR emitidos por semana, por origen' : 'QR emitidos por día, por origen'} columns={columns} names={names} />
          <TableView
            caption={weekly ? 'QR emitidos por semana' : 'QR emitidos por día'}
            head={[weekly ? 'Semana' : 'Día', ...DAY_ORIGINS.map((o) => ORIGIN_LABEL[o]), 'Total']}
            rows={tableRows}
          />
        </>
      )}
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
      name: 'Sin sector',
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
  const present = ORIGINS.filter((o) => sectors.some((s) => s[o] > 0))
  const legend: { key: string; label: string; tick?: boolean }[] = present.map((o) => ({ key: o, label: ORIGIN_LABEL[o] }))
  if (hasDrawnMarker(rows)) legend.push({ key: 'cupo', label: 'Cupo de venta', tick: true })

  return (
    <section className="pn-panel" aria-labelledby="rs-sector">
      <div className="pn-panel-head">
        <h2 id="rs-sector" className="pn-panel-title">Por sector</h2>
      </div>
      {rows.length === 0 ? (
        <p className="pn-muted">Esta fecha todavía no tiene sectores.</p>
      ) : (
        <>
          <Legend items={legend} />
          <BarList label="QR por sector, por origen" rows={rows} />
          <TableView
            caption="QR por sector"
            head={['Sector', ...ORIGINS.map((o) => ORIGIN_LABEL[o]), 'Ya entraron', 'Cupo de venta']}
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
  const { allowed, qr, nfc } = dash.door
  const { bins, points, outside } = slotBins(dash.entries_by_slot)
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
        {allowed > 0 && columns.length > 0 && <p className="pn-panel-note">Cada media hora</p>}
      </div>
      {allowed === 0 || columns.length === 0 ? (
        <p className="pn-muted">Cuando empiece a entrar gente vas a ver acá cómo se llena la noche.</p>
      ) : (
        <>
          <ColumnChart label="Ingresos en la puerta cada media hora" columns={columns} names={{ entradas: 'Ingresos' }} anchor={anchor} hourly />
          {outside > 0 && (
            <p className="pn-rs-foot">
              {plural(outside, 'ingreso quedó', 'ingresos quedaron')} fuera del gráfico porque fueron en otro horario (están en la tabla).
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
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Recaudación

function Revenue({ dash }: Dash) {
  const { weekly, bins } = dayBins(dash.revenue_by_day)
  const columns: Column[] = bins.map((bin) => ({
    key: bin.key,
    label: bin.label,
    title: bin.title,
    parts: [{ key: 'recaudado', value: sum(bin.rows.map((row) => row.amount)) }],
  }))
  const tableRows = columns
    .filter((c) => c.parts[0].value > 0)
    .map((c) => ({ key: c.key, cells: [c.title, formatMoney(c.parts[0].value)] }))

  return (
    <section className="pn-panel" aria-labelledby="rs-recaudacion">
      <div className="pn-panel-head">
        <h2 id="rs-recaudacion" className="pn-panel-title">{weekly ? 'Recaudación por semana' : 'Recaudación por día'}</h2>
        <p className="pn-panel-note">En pesos</p>
      </div>
      {columns.length === 0 ? (
        <p className="pn-muted">Todavía no hay compras pagadas.</p>
      ) : (
        <>
          <ColumnChart
            label={weekly ? 'Recaudación por semana' : 'Recaudación por día'}
            columns={columns}
            names={{ recaudado: 'Recaudado' }}
            formatValue={formatMoney}
            money
          />
          <TableView caption="Recaudación" head={[weekly ? 'Semana' : 'Día', 'Recaudado']} rows={tableRows} />
        </>
      )}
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
              {formatCount(freeQrUsed(dash.by_origin))} de {formatCount(cap)} QR sin cargo: invitados y pases de RRPP, y entradas
              canjeadas
            </p>
          )}
        </div>
        {rows.length > 0 && (
          <Link href={`${base}/rrpp`} className="pn-link pn-small">
            Ver todos los RRPP
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="pn-empty">
          <p>Cuando los RRPP manden invitaciones vas a ver acá quién trae más gente.</p>
          <Link href={`${base}/rrpp`} className="pn-btn is-secondary is-sm">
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
