import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { Logo } from '@/components/Logo'
import { PageLoading } from '@/components/PageStates'
import { SealedArt } from '@/components/SealedArt'
import { hasRole, requireUser } from '@/lib/auth'
import { anyFlyerUrl, upcomingSince } from '@/lib/events'
import { firstName, formatShortNight, formatShortWhen } from '@/lib/format'
import { getMyRewards, getPointsRules } from '@/lib/rewards'
import { formatPoints } from '@/lib/rewards-shared'
import { whatsappLink } from '@/lib/share'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Panel RRPP' }

export default function RrppPage() {
  return (
    <Suspense fallback={<PageLoading label="Cargando tus fechas…" />}>
      <RrppHome />
    </Suspense>
  )
}

async function RrppHome() {
  const user = await requireUser('/rrpp')
  if (!hasRole(user, 'rrpp')) notFound()

  const supabase = await createClient()
  const [{ data: events }, { data: statuses }, me, rules] = await Promise.all([
    supabase
      .from('events')
      .select('id, name, starts_at, is_locked, flyer_path, flyer_square_path')
      .eq('status', 'publicado')
      .eq('is_test', user.isTest)
      .gte('starts_at', upcomingSince())
      .order('starts_at', { ascending: true }),
    supabase.rpc('rrpp_event_status'),
    // Si los puntos fallan, las fechas para invitar se ven igual.
    getMyRewards().catch(() => null),
    getPointsRules().catch(() => null),
  ])
  const statusByEvent = new Map((statuses ?? []).map((s) => [s.event_id, s]))
  const manager = statuses?.find((s) => s.manager_name)
  const enabled = (events ?? []).filter((e) => statusByEvent.get(e.id)?.enabled)
  const waiting = (events ?? []).filter((e) => !statusByEvent.get(e.id)?.enabled)

  return (
    <div className="page">
      <p className="kicker">Panel RRPP</p>
      <h1 className="page-title">Hola, {firstName(user.fullName) || 'RRPP'}</h1>
      {enabled.length > 0 && <p className="muted">Elegí la fecha para ver o transferir tus QR.</p>}

      {me && (
        <Link href="/rewards#ranking" className="card link-card rrpp-rank">
          {!me.staff && (
            <span className="rrpp-rank-stat">
              <span className="my-rank-label">Puesto</span>
              <span className="my-rank-value">{me.position ? `#${me.position}` : '–'}</span>
            </span>
          )}
          <span className="rrpp-rank-stat">
            <span className="my-rank-label">Noches</span>
            <span className="my-rank-value">{me.attendances}</span>
          </span>
          <span className="rrpp-rank-stat">
            <span className="my-rank-label">Puntos</span>
            <span className="my-rank-value">{me.season_points.toLocaleString('es-AR')}</span>
          </span>
          <span className="rw-rrpp-note">
            {rules && rules.invitado_rrpp > 0 ? `Cada invitado tuyo que entra te suma ${formatPoints(rules.invitado_rrpp)}. ` : ''}
            <span className="link-hint">Ver el ranking →</span>
          </span>
        </Link>
      )}

      {!events?.length ? (
        <div className="empty">
          <p className="empty-title">No hay fechas publicadas</p>
          <p>Cuando se publique la próxima, la vas a ver acá.</p>
        </div>
      ) : (
        <>
          {enabled.length > 0 && (
            <ul className="list">
              {enabled.map((event) => {
                const status = statusByEvent.get(event.id)!
                const flyer = anyFlyerUrl(event)
                const pct = status.used ? Math.round((status.in_hand / status.used) * 100) : 0
                return (
                  <li key={event.id}>
                    <Link href={`/rrpp/${event.id}`} className="card admin-event link-card">
                      <div className="admin-event-main">
                        <div className="admin-event-thumb">
                          {event.is_locked ? (
                            <SealedArt compact />
                          ) : flyer ? (
                            // eslint-disable-next-line @next/next/no-img-element -- miniatura del flyer
                            <img src={flyer} alt="" />
                          ) : (
                            <Logo title="" />
                          )}
                        </div>
                        <div className="admin-event-info">
                          <p className="card-title"><EventName name={event.name} /></p>
                          <p className="muted">{formatShortWhen(event.starts_at)}</p>
                          <p className="quota-text">{inHand(status)}</p>
                          <span className="quota-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                        </div>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          {waiting.length > 0 && (
            <div className="card notice">
              <p className="card-title">{enabled.length > 0 ? 'Todavía sin QR' : 'Todavía no te entregaron QR'}</p>
              <p className="muted">{waiting.map((e) => formatShortNight(e.starts_at)).join(', ')}</p>
              <p className="muted">
                Te los entregan cuando hacés la primera difusión. Avisale a {manager?.manager_name ?? 'tu organizador'} cuando la hagas.
              </p>
              {manager?.manager_name && (
                <a
                  href={whatsappLink(manager.manager_phone, `¡Hola ${firstName(manager.manager_name)}! Soy ${user.fullName || 'RRPP de Rio'}. Ya hice la primera difusión.`)}
                  target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-block"
                >
                  Avisarle por WhatsApp
                </a>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Lo que tiene en la mano, dicho igual que adentro de la fecha: el suyo por un lado y los de invitar por otro. */
function inHand({ in_hand, spare }: { in_hand: number; spare: number }) {
  if (in_hand === 0) return 'No te quedan QR'
  if (spare === 0) return 'Te queda el tuyo'
  if (in_hand === spare) return <>Te {spare === 1 ? 'queda' : 'quedan'} <strong>{spare}</strong> para invitar</>
  return <>Tenés <strong>{in_hand}</strong> QR: el tuyo y {spare} para invitar</>
}
