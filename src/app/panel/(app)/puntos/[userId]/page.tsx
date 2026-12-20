import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { getRedemptions } from '../canjes/data'
import { RedemptionsTable } from '../canjes/RedemptionsTable'
import { NoSeasons, pickSeason, seasonHref, seasonLabel, SeasonSwitch } from '../PuntosNav'
import { AdjustPointsForm } from './AdjustPointsForm'
import { getMovements, getPersonTotals, type PersonTotals } from './data'
import { MovementsTable } from './MovementsTable'

export const metadata: Metadata = { title: 'Puntos de una persona' }

const UUID_RE = /^[0-9a-f-]{36}$/

export default function UserPointsPage(props: PageProps<'/panel/puntos/[userId]'>) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando los puntos…" />}>
      <UserPoints {...props} />
    </Suspense>
  )
}

async function UserPoints({ params, searchParams }: PageProps<'/panel/puntos/[userId]'>) {
  const [{ userId }, query] = await Promise.all([params, searchParams])
  await requireStaff(UUID_RE.test(userId) ? `/panel/puntos/${userId}` : '/panel/puntos')
  if (!UUID_RE.test(userId)) notFound()

  const supabase = await createClient()
  const [{ data: person }, { data: seasons }] = await Promise.all([
    supabase
      .from('profiles')
      .select('full_name, email, phone, user_roles!user_roles_user_id_fkey(role)')
      .eq('id', userId)
      .maybeSingle(),
    supabase.from('seasons').select('id, name, is_current, starts_on, ends_on').order('starts_on', { ascending: false }),
  ])
  if (!person) notFound()
  const season = seasons?.find((s) => s.id === pickSeason(seasons, query.temporada)?.id)

  const roles = person.user_roles.map((r) => r.role)
  const staff = roles.some((role) => role === 'organizador' || role === 'acreditador' || role === 'barra')

  const header = (
    <>
      <Link href={seasonHref('/panel/puntos', season)} className="pn-crumb">
        ← Ranking
      </Link>
      <header className="pn-head">
        <div className="pn-stack gn-head-text">
          <h1 className="pn-title gn-person-name">
            <span className="gn-break">{person.full_name || 'Sin nombre'}</span>
            {roles.includes('rrpp') && <span className="pn-chip">RRPP</span>}
          </h1>
          <p className="gn-contact">
            {person.email && <span className="gn-break">{person.email}</span>}
            {person.phone && <span>{person.phone}</span>}
          </p>
        </div>
      </header>
    </>
  )

  if (!seasons || !season) {
    return (
      <>
        {header}
        <NoSeasons />
      </>
    )
  }

  const [totals, redemptions, ledger] = await Promise.all([
    getPersonTotals(userId, season, seasons),
    getRedemptions({ userId }),
    getMovements(userId, season.id),
  ])
  const label = seasonLabel(season.name)

  return (
    <>
      {header}
      <SeasonSwitch path={`/panel/puntos/${userId}`} seasons={seasons} season={season} />
      {staff && <p className="pn-notice is-info">Es parte del personal de Rio: no compite en el ranking.</p>}

      <div className="gn-person">
        <Totals totals={totals} seasonName={label} />
        <AdjustPointsForm key={season.id} userId={userId} seasonId={season.id} seasonName={label} />
      </div>

      <section className="pn-panel is-flush" aria-labelledby="h-canjes">
        <div className="pn-panel-head">
          <h2 id="h-canjes" className="pn-panel-title">
            Canjes
          </h2>
          <ListNote shown={redemptions.rows.length} total={redemptions.total} scope="En todas las temporadas" />
        </div>
        {redemptions.error ? (
          <p className="pn-error gn-pad" role="alert">
            No se pudieron cargar los canjes: {redemptions.error}
          </p>
        ) : redemptions.rows.length > 0 ? (
          <RedemptionsTable rows={redemptions.rows} />
        ) : (
          <div className="pn-empty">
            <p>Todavía no canjeó ningún premio.</p>
          </div>
        )}
      </section>

      <section className="pn-panel is-flush" aria-labelledby="h-movs">
        <div className="pn-panel-head">
          <h2 id="h-movs" className="pn-panel-title">
            Movimientos
          </h2>
          <ListNote shown={ledger.movements.length} total={ledger.total} scope={label} />
        </div>
        {ledger.error ? (
          <p className="pn-error gn-pad" role="alert">
            No se pudieron cargar los movimientos: {ledger.error}
          </p>
        ) : ledger.movements.length > 0 ? (
          <MovementsTable rows={ledger.movements} />
        ) : (
          <div className="pn-empty">
            <p>Sin movimientos en {label}. Si hace falta, cargale un bonus o un ajuste con el formulario.</p>
          </div>
        )}
      </section>
    </>
  )
}

/** "Temporada 2027 · 12" o, si no entran todos, cuántos se muestran. */
function ListNote({ shown, total, scope }: { shown: number; total: number; scope: string }) {
  if (shown === 0) return null
  return (
    <p className="pn-panel-note gn-note">
      <span>{scope}</span>
      <span>{total > shown ? `Los ${shown} más recientes de ${total.toLocaleString('es-AR')}` : total}</span>
    </p>
  )
}

function Totals({ totals, seasonName }: { totals: PersonTotals | null; seasonName: string }) {
  const figure = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString('es-AR'))
  return (
    <section className="pn-panel" aria-labelledby="h-total">
      <h2 id="h-total" className="pn-panel-title">
        Sus puntos
      </h2>
      <dl className="gn-figures">
        <div className="is-main">
          <dt>Para canjear</dt>
          <dd>{figure(totals?.balance)}</dd>
        </div>
        <div>
          <dt>Ganados en {seasonName}</dt>
          <dd>{figure(totals?.seasonPoints)}</dd>
        </div>
        <div>
          <dt>Asistencias en {seasonName}</dt>
          <dd>{figure(totals?.attendances)}</dd>
        </div>
      </dl>
      {totals ? (
        <p className="pn-hint">
          Para canjear cuenta lo ganado en todas las temporadas menos lo canjeado. El ranking usa los ganados en la temporada: canjear no
          los baja.
        </p>
      ) : (
        <p className="pn-error" role="alert">
          No se pudieron sumar los puntos. Recargá la página.
        </p>
      )}
    </section>
  )
}
