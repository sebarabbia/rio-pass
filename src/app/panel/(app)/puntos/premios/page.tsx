import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { formatPrizePositions, PRIZE_POSITIONS, type League } from '@/lib/ranking'
import { createClient } from '@/lib/supabase/server'
import { NoSeasons, pickSeason, PuntosFilters, PuntosHead, PuntosTabs, seasonLabel } from '../PuntosNav'
import { PrizeForm } from './PrizeForm'
import { PrizeItem } from './PrizeItem'

export const metadata: Metadata = { title: 'Premios' }

export default function PrizesPage({ searchParams }: PageProps<'/panel/puntos/premios'>) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando los premios…" />}>
      <Prizes searchParams={searchParams} />
    </Suspense>
  )
}

async function Prizes({ searchParams }: { searchParams: PageProps<'/panel/puntos/premios'>['searchParams'] }) {
  await requireStaff('/panel/puntos/premios')

  const params = await searchParams
  const league: League = params.liga === 'rrpp' ? 'rrpp' : 'clientes'
  const supabase = await createClient()
  const { data: seasons } = await supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false })
  const season = pickSeason(seasons, params.temporada)

  if (!seasons || !season) {
    return (
      <>
        <PuntosHead />
        <PuntosTabs current="premios" league={league} />
        <NoSeasons />
      </>
    )
  }

  // Sin caché: el panel siempre ve lo último que se cargó.
  const { data: prizes, error } = await supabase
    .from('season_prizes')
    .select('id, position_from, position_to, title, description')
    .eq('season_id', season.id)
    .eq('league', league)
    .order('position_from')
  const list = prizes ?? []
  const nextFree = list.reduce((max, p) => Math.max(max, p.position_to), 0) + 1
  const name = seasonLabel(season.name)

  return (
    <>
      <PuntosHead />
      <PuntosTabs current="premios" season={season} league={league} />
      <PuntosFilters path="/panel/puntos/premios" seasons={seasons} season={season} league={league} />

      {error && <p className="pn-error" role="alert">No se pudieron cargar los premios: {error.message}</p>}

      <div className="gn-prizes-layout">
        <section className="pn-panel is-flush" aria-labelledby="h-prizes">
          <div className="pn-panel-head">
            <h2 id="h-prizes" className="pn-panel-title">
              {league === 'rrpp' ? 'Premios de RRPP' : 'Premios de clientes'}
            </h2>
            <p className="pn-panel-note">{name}</p>
          </div>
          {list.length === 0 ? (
            <div className="pn-empty">
              <p>Todavía no cargaste premios para {name}. Agregá el primero con el formulario.</p>
            </div>
          ) : (
            <ul className="gn-prizes">
              {list.map((prize) => (
                <PrizeItem key={prize.id} prize={prize} positions={formatPrizePositions(prize.position_from, prize.position_to)} />
              ))}
            </ul>
          )}
        </section>

        <section className="pn-panel" aria-labelledby="h-new-prize">
          <div className="pn-panel-head">
            <h2 id="h-new-prize" className="pn-panel-title">
              Agregar premio
            </h2>
          </div>
          <PrizeForm key={`${season.id}-${league}`} seasonId={season.id} league={league} suggestedFrom={Math.min(nextFree, 1000)} />
          <p className="pn-hint">
            {league === 'rrpp'
              ? 'Los premios de RRPP se ven solo en el ranking interno (RRPP y organizadores).'
              : `Se ven en el ranking de la web, debajo de la tabla. La web marca la zona de premio hasta el puesto ${PRIZE_POSITIONS}.`}
          </p>
        </section>
      </div>
    </>
  )
}
