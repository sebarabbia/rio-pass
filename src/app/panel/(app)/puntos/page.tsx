import type { Metadata } from 'next'
import Link from 'next/link'
import { Fragment, Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { PRIZE_POSITIONS, type League } from '@/lib/ranking'
import { createClient } from '@/lib/supabase/server'
import { NoSeasons, pickSeason, PuntosFilters, PuntosHead, PuntosTabs, seasonLabel } from './PuntosNav'

export const metadata: Metadata = { title: 'Puntos' }

export default function PointsAdminPage({ searchParams }: PageProps<'/panel/puntos'>) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando el ranking…" />}>
      <PointsAdmin searchParams={searchParams} />
    </Suspense>
  )
}

async function PointsAdmin({ searchParams }: { searchParams: PageProps<'/panel/puntos'>['searchParams'] }) {
  await requireStaff('/panel/puntos')

  const params = await searchParams
  const league: League = params.liga === 'rrpp' ? 'rrpp' : 'clientes'
  const supabase = await createClient()
  const { data: seasons } = await supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false })
  const season = pickSeason(seasons, params.temporada)

  if (!seasons || !season) {
    return (
      <>
        <PuntosHead />
        <PuntosTabs current="ranking" league={league} />
        <NoSeasons />
      </>
    )
  }

  const { data: rows, error } = await supabase.rpc('admin_season_ranking', { _season_id: season.id, _league: league })
  const personHref = (userId: string) =>
    `/panel/puntos/${userId}?temporada=${season.id}${league === 'rrpp' ? '&liga=rrpp' : ''}`

  return (
    <>
      <PuntosHead />
      <PuntosTabs current="ranking" season={season} league={league} />
      <PuntosFilters path="/panel/puntos" seasons={seasons} season={season} league={league} />

      {error && <p className="pn-error" role="alert">No se pudo cargar el ranking: {error.message}</p>}

      <section className="pn-panel is-flush" aria-labelledby="h-ranking">
        <div className="pn-panel-head">
          <h2 id="h-ranking" className="pn-panel-title">
            {league === 'rrpp' ? 'Ranking de RRPP' : 'Ranking de clientes'}
          </h2>
          <p className="pn-panel-note gn-note">
            <span>{seasonLabel(season.name)}</span>
            {rows && rows.length > 0 && (
              <span>
                {rows.length} {rows.length === 1 ? 'persona con puntos' : 'personas con puntos'}
              </span>
            )}
          </p>
        </div>

        {!rows?.length ? (
          !error && (
            <div className="pn-empty">
              <p>
                Nadie sumó puntos en {seasonLabel(season.name)}. Se suman solos con cada ingreso validado; para cargarle puntos
                a alguien a mano, buscalo en Usuarios.
              </p>
              <Link href="/panel/usuarios" className="pn-btn is-secondary">
                Ir a Usuarios
              </Link>
            </div>
          )
        ) : (
          <div className="pn-table-wrap">
            <table className="pn-table is-stack gn-ranking">
              <thead>
                <tr>
                  <th scope="col" className="is-tight">Puesto</th>
                  <th scope="col">Nombre</th>
                  <th scope="col" className="is-num">Puntos</th>
                  <th scope="col" className="is-num">Asistencias</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.user_id}>
                    <tr>
                      <td className="is-tight" data-label="Puesto">
                        <span className={`gn-pos${r.pos <= PRIZE_POSITIONS ? ' is-prize' : ''}`}>{r.pos}</span>
                      </td>
                      <td>
                        <Link href={personHref(r.user_id)} className="pn-row-link">
                          {r.full_name || 'Sin nombre'}
                        </Link>
                        {r.email && <span className="pn-cell-sub gn-break">{r.email}</span>}
                        {r.phone && <span className="pn-cell-sub">{r.phone}</span>}
                      </td>
                      <td className="is-num" data-label="Puntos">
                        <strong>{r.points}</strong>
                      </td>
                      <td className="is-num" data-label="Asistencias">
                        {r.attendances}
                      </td>
                    </tr>
                    {r.pos === PRIZE_POSITIONS && rows.length > PRIZE_POSITIONS && (
                      <tr className="gn-cut">
                        <td colSpan={4}>Hasta acá, la zona de premio (top {PRIZE_POSITIONS})</td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="pn-muted pn-small">
        Para cargarle puntos a alguien que todavía no está en el ranking, buscalo en{' '}
        <Link href="/panel/usuarios" className="pn-link">
          Usuarios
        </Link>{' '}
        y tocá “Ver puntos”.
      </p>
    </>
  )
}
