import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { formatShortDay, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import type { League, PointsReason } from '@/lib/ranking'
import { createClient } from '@/lib/supabase/server'
import { LinkSwitch, NoSeasons, pickSeason, puntosHref, seasonLabel } from '../PuntosNav'
import { AdjustPointsForm } from './AdjustPointsForm'

export const metadata: Metadata = { title: 'Puntos de una persona' }

const UUID_RE = /^[0-9a-f-]{36}$/

// En el panel el motivo "premio" del historial se llama "Bonus", para no confundirlo
// con los premios de la temporada (pestaña Premios).
const REASON: Record<PointsReason, { label: string; chip: string }> = {
  asistencia: { label: 'Asistencia', chip: '' },
  compra: { label: 'Compra', chip: '' },
  ajuste: { label: 'Ajuste', chip: 'is-warn' },
  premio: { label: 'Bonus', chip: 'is-ok' },
}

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
  const league: League = query.liga === 'rrpp' ? 'rrpp' : 'clientes'

  const supabase = await createClient()
  const [{ data: person }, { data: seasons }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, phone').eq('id', userId).maybeSingle(),
    supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false }),
  ])
  if (!person) notFound()
  const season = pickSeason(seasons, query.temporada)

  const { data: movements, error } = season
    ? await supabase
        .from('points_ledger')
        .select('id, points, reason, note, created_at, events(name), creator:profiles!points_ledger_created_by_fkey(full_name)')
        .eq('user_id', userId)
        .eq('season_id', season.id)
        .order('created_at', { ascending: false })
    : { data: [], error: null }
  const total = (movements ?? []).reduce((sum, m) => sum + m.points, 0)
  const nights = (movements ?? []).filter((m) => m.reason === 'asistencia').length

  return (
    <>
      <Link href={puntosHref('/panel/puntos', season, league)} className="pn-crumb">
        ← Ranking
      </Link>
      <header className="pn-head">
        <div className="gn-head-text">
          <h1 className="pn-title">{person.full_name || 'Sin nombre'}</h1>
          <p className="gn-contact">
            {person.email && <span className="gn-break">{person.email}</span>}
            {person.phone && <span>{person.phone}</span>}
          </p>
        </div>
      </header>

      {!seasons || !season ? (
        <NoSeasons />
      ) : (
        <>
          {seasons.length > 1 && (
            <div className="gn-toolbar">
              <LinkSwitch
                label="Temporada"
                items={seasons.map((s) => ({
                  key: s.id,
                  href: `/panel/puntos/${userId}?temporada=${s.id}${league === 'rrpp' ? '&liga=rrpp' : ''}`,
                  label: s.name,
                  current: s.id === season.id,
                }))}
              />
            </div>
          )}

          <div className="gn-person">
            <div className="pn-stack">
              <section className="pn-panel gn-total-panel" aria-labelledby="h-total">
                <h2 id="h-total" className="pn-panel-title">
                  {seasonLabel(season.name)}
                </h2>
                <p className="gn-total">
                  <span className="gn-total-num">{total}</span>
                  <span className="gn-total-unit">{Math.abs(total) === 1 ? 'punto' : 'puntos'}</span>
                </p>
                <p className="pn-muted pn-small">
                  {nights === 0 ? 'Todavía sin noches validadas en la puerta.' : `${nights} ${nights === 1 ? 'noche validada' : 'noches validadas'} en la puerta.`}
                </p>
              </section>
              <AdjustPointsForm key={season.id} userId={userId} seasonId={season.id} seasonName={seasonLabel(season.name)} />
            </div>

            <section className="pn-panel is-flush" aria-labelledby="h-movs">
              <div className="pn-panel-head">
                <h2 id="h-movs" className="pn-panel-title">Movimientos</h2>
                {movements && movements.length > 0 && <p className="pn-panel-note">{movements.length}</p>}
              </div>
              {error && <p className="pn-error gn-pad">No se pudieron cargar los movimientos: {error.message}</p>}
              {movements && movements.length > 0 ? (
                <div className="pn-table-wrap">
                  <table className="pn-table is-stack">
                    <thead>
                      <tr>
                        <th scope="col">Fecha</th>
                        <th scope="col">Detalle</th>
                        <th scope="col" className="is-num">Puntos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.map((m) => (
                        <tr key={m.id}>
                          <td className="gn-nowrap" data-label="Fecha">
                            <time dateTime={m.created_at}>
                              {formatShortDay(m.created_at)}, {formatTime(m.created_at)}
                            </time>
                          </td>
                          <td>
                            <span className={`pn-chip ${REASON[m.reason].chip}`}>{REASON[m.reason].label}</span>
                            {m.events?.name && <span className="pn-cell-sub">{m.events.name}</span>}
                            {m.note && <span className="pn-cell-sub">{m.note}</span>}
                            {m.creator?.full_name && <span className="pn-cell-sub">Cargado por {m.creator.full_name}</span>}
                          </td>
                          <td className="is-num" data-label="Puntos">
                            <strong className={m.points < 0 ? 'gn-negative' : undefined}>{m.points > 0 ? `+${m.points}` : m.points}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                !error && (
                  <div className="pn-empty">
                    <p>Sin movimientos en {seasonLabel(season.name)}. Si hace falta, cargale un bonus o un ajuste con el formulario.</p>
                  </div>
                )
              )}
            </section>
          </div>
        </>
      )}
    </>
  )
}
