import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { LockIcon } from '@/components/SealedArt'
import { anyFlyerUrl, upcomingSince } from '@/lib/events'
import { formatShortNight, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/database.types'
import { SubmitButton } from '@/components/SubmitButton'
import { PanelLoading } from '../../_components/PanelLoading'
import { STATUS_CHIP, STATUS_LABEL } from '../../_components/event-status'
import '../../styles/prueba.css'
import { createTestEvent } from './[id]/prueba/actions'
import { revealEvent, setEventStatus } from './actions'
import { SeasonPicker } from './SeasonPicker'
import { setCurrentSeason } from './season-actions'

export const metadata: Metadata = { title: 'Eventos' }

/** ?temporada=sin: las fechas que no tienen temporada asignada. */
const NONE = 'sin'
const count = new Intl.NumberFormat('es-AR')

type Numbers = Database['public']['Functions']['season_event_numbers']['Returns'][number]
type EventRow = {
  id: string
  name: string
  starts_at: string
  status: Database['public']['Enums']['event_status']
  flyer_path: string | null
  flyer_square_path: string | null
  is_locked: boolean
  secret: { name: string; flyer_path: string | null; flyer_square_path: string | null } | null
}

export default function EventsPage({ searchParams }: PageProps<'/panel/eventos'>) {
  return (
    <Suspense
      fallback={
        <>
          <PageHead />
          <PanelLoading label="Cargando fechas…" />
        </>
      }
    >
      <Events searchParams={searchParams} />
    </Suspense>
  )
}

function PageHead({ children }: { children?: React.ReactNode }) {
  return (
    <header className="pn-head">
      <h1 className="pn-title">Eventos</h1>
      {children && <div className="pn-actions">{children}</div>}
    </header>
  )
}

async function Events({ searchParams }: { searchParams: PageProps<'/panel/eventos'>['searchParams'] }) {
  const [query] = await Promise.all([searchParams, requireStaff('/panel/eventos')])
  const supabase = await createClient()

  // La fecha de prueba va aparte: no es de ninguna temporada ni suma en los totales.
  const [{ data: seasonRows }, { count: withoutSeason }, { data: testEvent, error: testError }] = await Promise.all([
    supabase.from('seasons').select('id, name, starts_on, ends_on, is_current').order('starts_on', { ascending: false }),
    supabase.from('events').select('id', { count: 'exact', head: true }).is('season_id', null).eq('is_test', false),
    supabase.from('events').select('id, name, starts_at').eq('is_test', true).maybeSingle(),
  ])
  const seasons = seasonRows ?? []

  // Por defecto, la temporada actual (2027). Sin temporadas cargadas, las fechas sueltas.
  const wanted = typeof query.temporada === 'string' ? query.temporada : ''
  const season = wanted === NONE ? null : (seasons.find((s) => s.id === wanted) ?? seasons.find((s) => s.is_current) ?? seasons[0] ?? null)
  const selected = season?.id ?? NONE

  const eventsQuery = supabase
    .from('events')
    .select('id, name, starts_at, status, flyer_path, flyer_square_path, is_locked, secret:event_secrets(name, flyer_path, flyer_square_path)')
    .eq('is_test', false)
    .order('starts_at', { ascending: true })
  const [{ data, error }, { data: numberRows, error: numbersError }] = await Promise.all([
    season ? eventsQuery.eq('season_id', season.id) : eventsQuery.is('season_id', null),
    // Con null, la función cuenta las fechas sin temporada (los tipos generados no lo reflejan).
    supabase.rpc('season_event_numbers', { _season_id: (season?.id ?? null) as string }),
  ])
  const events: EventRow[] = data ?? []
  const numbers = new Map((numberRows ?? []).map((n) => [n.event_id, n]))

  const since = upcomingSince()
  const upcoming = events.filter((e) => e.starts_at >= since)
  const past = events.filter((e) => e.starts_at < since).reverse()
  const newHref = `/panel/eventos/nueva?temporada=${selected}`

  const totals = events.reduce(
    (acc, e) => {
      const n = numbers.get(e.id)
      return {
        issued: acc.issued + (n?.issued ?? 0),
        sold: acc.sold + (n?.sold ?? 0),
        courtesies: acc.courtesies + (n?.courtesies ?? 0),
        entries: acc.entries + (n?.entries ?? 0),
      }
    },
    { issued: 0, sold: 0, courtesies: 0, entries: 0 },
  )

  const test = testEvent ? (
    <section className="pn-panel pn-test-card" aria-labelledby="fecha-prueba">
      <span className="pn-chip is-warn">Prueba</span>
      <h2 id="fecha-prueba" className="pn-panel-title">
        {testEvent.name}, {formatShortNight(testEvent.starts_at)}
      </h2>
      <Link href={`/panel/eventos/${testEvent.id}/prueba`} className="pn-btn is-secondary">
        Abrir
      </Link>
    </section>
  ) : testError ? null : (
    <ActionForm action={createTestEvent} success="Fecha de prueba creada">
      <SubmitButton className="pn-btn is-secondary" pendingText="Creando…">
        Crear fecha de prueba
      </SubmitButton>
    </ActionForm>
  )

  return (
    <>
      <PageHead>
        <SeasonPicker seasons={seasons} selected={selected} showNone={Boolean(withoutSeason) || selected === NONE} />
        {season && !season.is_current && (
          <ActionForm action={setCurrentSeason} success={`«${season.name}» ahora es la temporada actual`}>
            <input type="hidden" name="id" value={season.id} />
            <ConfirmSubmit
              className="pn-btn is-ghost"
              message={`¿Usar «${season.name}» como temporada actual? La web va a mostrar su ranking y las fechas nuevas se van a cargar en ella.`}
            >
              Usar como actual
            </ConfirmSubmit>
          </ActionForm>
        )}
        <Link href={newHref} className="pn-btn">
          Nueva fecha
        </Link>
      </PageHead>

      {error && (
        <p className="pn-error" role="alert">
          No se pudieron cargar las fechas: {error.message}
        </p>
      )}
      {numbersError && !error && (
        <p className="pn-notice" role="alert">
          No se pudieron cargar los números de las fechas. Recargá la página para verlos.
        </p>
      )}

      {events.length === 0 && !error && (
        <section className="pn-panel is-flush" aria-label="Fechas">
          <div className="pn-empty">
            <p>
              {season
                ? `Todavía no hay fechas en ${season.name}.`
                : seasons.length > 0
                  ? 'No hay fechas sin temporada.'
                  : 'Todavía no hay fechas.'}
            </p>
            <Link href={newHref} className="pn-btn is-secondary">
              Nueva fecha
            </Link>
          </div>
        </section>
      )}

      {events.length === 0 && test}

      {events.length > 0 && (
        <>
          <section className="pn-panel pn-ev-totals" aria-label={season ? `Números de ${season.name}` : 'Números de las fechas sin temporada'}>
            <dl>
              <Figure label="Fechas" value={events.length} />
              <Figure label="QR emitidos" value={totals.issued} />
              <Figure label="Vendidas" value={totals.sold} />
              <Figure label="Cortesías" value={totals.courtesies} />
              <Figure label="Ingresaron" value={totals.entries} />
            </dl>
          </section>
          {upcoming.length > 0 ? (
            <EventsTable title="Próximas fechas" events={upcoming} numbers={numbers} />
          ) : (
            <section className="pn-panel is-flush" aria-labelledby="fechas-proximas">
              <div className="pn-panel-head">
                <h2 id="fechas-proximas" className="pn-panel-title">
                  Próximas fechas
                </h2>
              </div>
              <div className="pn-empty">
                <p>No hay fechas próximas{season ? ` en ${season.name}` : ''}.</p>
                <Link href={newHref} className="pn-btn is-secondary">
                  Nueva fecha
                </Link>
              </div>
            </section>
          )}
          {test}
          {past.length > 0 && <EventsTable title="Fechas anteriores" events={past} numbers={numbers} past />}
        </>
      )}
    </>
  )
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{count.format(value)}</dd>
    </div>
  )
}

function EventsTable({ title, events, numbers, past = false }: { title: string; events: EventRow[]; numbers: Map<string, Numbers>; past?: boolean }) {
  const headingId = past ? 'fechas-anteriores' : 'fechas-proximas'
  return (
    <section className={`pn-panel is-flush${past ? ' pn-ev-past' : ''}`} aria-labelledby={headingId}>
      <div className="pn-panel-head">
        <h2 id={headingId} className="pn-panel-title">
          {title}
        </h2>
        <p className="pn-panel-note">{events.length === 1 ? '1 fecha' : `${events.length} fechas`}</p>
      </div>
      <div className="pn-table-wrap">
        <table className="pn-table is-stack is-tap pn-ev-table">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Nombre</th>
              <th scope="col">Estado</th>
              <th scope="col" className="is-num">QR emitidos</th>
              <th scope="col" className="is-num">Vendidas</th>
              <th scope="col" className="is-num">Cortesías</th>
              <th scope="col" className="is-num">Ingresaron</th>
              <th scope="col">
                <span className="pn-ev-sr">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <EventItem key={event.id} event={event} numbers={numbers.get(event.id)} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function EventItem({ event, numbers }: { event: EventRow; numbers?: Numbers }) {
  // Las fechas secretas se listan con su nombre real (en la web dicen "Fecha secreta").
  const secret = event.is_locked ? event.secret : null
  const name = secret?.name ?? event.name
  const flyer = anyFlyerUrl(secret ?? event)

  return (
    <tr>
      <td className="pn-ev-when">
        <span className="pn-ev-day">{formatShortNight(event.starts_at)}</span>
        <span className="pn-cell-sub">{formatTime(event.starts_at)} h</span>
      </td>
      <td className="pn-ev-name-cell">
        <div className="pn-ev-name">
          <span className="pn-ev-thumb" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura del flyer */}
            {flyer ? <img src={flyer} alt="" width={40} height={50} loading="lazy" /> : name.charAt(0)}
          </span>
          <span className="pn-ev-name-text">
            <Link href={`/panel/eventos/${event.id}`} className="pn-row-link">
              {name}
            </Link>
            {event.is_locked && (
              <span className="pn-chip is-dark">
                <LockIcon /> Secreta
              </span>
            )}
          </span>
        </div>
      </td>
      <td className="pn-ev-status">
        <span className={`pn-chip ${STATUS_CHIP[event.status]}`}>{STATUS_LABEL[event.status]}</span>
      </td>
      <td className="is-num" data-label="QR emitidos">
        {count.format(numbers?.issued ?? 0)}
      </td>
      <td className="is-num" data-label="Vendidas">
        {count.format(numbers?.sold ?? 0)}
      </td>
      <td className="is-num" data-label="Cortesías">
        {count.format(numbers?.courtesies ?? 0)}
      </td>
      <td className="is-num" data-label="Ingresaron">
        {count.format(numbers?.entries ?? 0)}
      </td>
      <td className="pn-ev-actions-cell">
        <div className="pn-ev-actions">
          {/* Solo publicar: sacar una fecha de la web corta la venta, y eso se hace en Editar. */}
          {event.status === 'borrador' && (
            <ActionForm action={setEventStatus} success={`«${name}» ya está en la web`} error="No se pudo publicar. Probá de nuevo.">
              <input type="hidden" name="id" value={event.id} />
              <input type="hidden" name="status" value="publicado" />
              <ConfirmSubmit
                className="pn-btn is-secondary is-sm"
                message={`¿Publicar «${name}»? ${event.is_locked ? `En la web se va a ver como «${event.name}».` : 'Ya se va a ver en la web.'}`}
              >
                Publicar<span className="pn-ev-sr"> {name}</span>
              </ConfirmSubmit>
            </ActionForm>
          )}
          {event.is_locked && (
            <ActionForm action={revealEvent} success={`«${name}» ya se ve en la web`}>
              <input type="hidden" name="id" value={event.id} />
              <ConfirmSubmit
                className="pn-btn is-ghost is-sm"
                message={`¿Revelar «${name}»? En la web se van a ver el nombre, la descripción y el flyer.`}
              >
                Revelar<span className="pn-ev-sr"> {name}</span>
              </ConfirmSubmit>
            </ActionForm>
          )}
        </div>
      </td>
    </tr>
  )
}
