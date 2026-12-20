import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { NoSeasons, pickSeason, PuntosHeader, seasonHref, seasonLabel, SeasonSwitch } from './PuntosNav'
import { RANKING_LIMIT, RankingTable } from './RankingTable'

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
  const supabase = await createClient()
  const { data: seasons } = await supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false })
  const season = pickSeason(seasons, params.temporada)

  const header = (
    <PuntosHeader current="ranking">
      El puntaje es el mismo para todos, el personal de Rio no compite y canjear premios no baja el ranking. Tocá a alguien para ver sus
      movimientos o cargarle puntos.
    </PuntosHeader>
  )

  if (!seasons || !season) {
    return (
      <>
        {header}
        <NoSeasons />
      </>
    )
  }

  const { data: rows, error } = await supabase.rpc('admin_rewards_ranking', { _season_id: season.id })

  return (
    <>
      {header}
      <SeasonSwitch path="/panel/puntos" seasons={seasons} season={season} />

      {error && <p className="pn-error" role="alert">No se pudo cargar el ranking: {error.message}</p>}

      <section className="pn-panel is-flush" aria-labelledby="h-ranking">
        <div className="pn-panel-head">
          <h2 id="h-ranking" className="pn-panel-title">
            Ranking
          </h2>
          <p className="pn-panel-note gn-note">
            <span>{seasonLabel(season.name)}</span>
            {rows && rows.length > 0 && (
              <span>
                {rows.length === RANKING_LIMIT
                  ? `Los primeros ${RANKING_LIMIT}`
                  : `${rows.length} ${rows.length === 1 ? 'persona con puntos' : 'personas con puntos'}`}
              </span>
            )}
          </p>
        </div>

        {!rows?.length ? (
          !error && (
            <div className="pn-empty">
              <p>
                Nadie sumó puntos en {seasonLabel(season.name)}. Se suman solos según las reglas; para cargarle puntos a alguien a
                mano, buscalo en Usuarios.
              </p>
              <Link href="/panel/usuarios" className="pn-btn is-secondary gn-tap">
                Ir a Usuarios
              </Link>
            </div>
          )
        ) : (
          <RankingTable rows={rows} personHref={(userId) => seasonHref(`/panel/puntos/${userId}`, season)} />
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
