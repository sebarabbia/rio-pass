import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { firstName, formatShortDay, formatTime } from '@/lib/format'
import { getOrganizers } from '@/lib/organizer'
import { requireStaff } from '@/lib/panel'
import { whatsappLink } from '@/lib/share'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { setRrppAccess, setRrppExtra } from './actions'

export const metadata: Metadata = { title: 'RRPP de la fecha' }

type Props = PageProps<'/panel/eventos/[id]/rrpp'>

const UUID_RE = /^[0-9a-f-]{36}$/
const STATES = { todos: 'Todos', sin: 'Sin habilitar', habilitados: 'Habilitados' } as const
type State = keyof typeof STATES

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

export default function EventRrppPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando RRPP…" />}>
      <EventRrpp {...props} />
    </Suspense>
  )
}

async function EventRrpp({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(id)) notFound()
  const me = await requireStaff(`/panel/eventos/${id}/rrpp`)

  const view = typeof query.ver === 'string' && query.ver ? query.ver : 'mios'
  const state: State = typeof query.estado === 'string' && Object.hasOwn(STATES, query.estado) ? (query.estado as State) : 'todos'
  const rawQ = typeof query.q === 'string' ? query.q.slice(0, 60) : ''
  const q = rawQ.trim().toLowerCase()

  const supabase = await createClient()
  const [{ data: event }, { data: board, error }, organizers, origin, { data: passes }, { count: redeemedCount }] = await Promise.all([
    supabase.from('events').select('id, name, starts_at, rrpp_invite_quota, rrpp_total_cap').eq('id', id).maybeSingle(),
    supabase.rpc('event_rrpp_board', { _event_id: id }),
    getOrganizers(supabase),
    getOrigin(),
    // El pase propio de cada RRPP también cuenta en "issued": se separa para mostrar cuántos invitó.
    supabase.from('tickets').select('rrpp_id, status').eq('event_id', id).eq('kind', 'rrpp').neq('status', 'anulado'),
    // Las entradas canjeadas con puntos comparten el tope con los QR de RRPP.
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('event_id', id).eq('kind', 'premio').neq('status', 'anulado'),
  ])
  if (!event) notFound()

  const passOf = new Map((passes ?? []).map((p) => [p.rrpp_id, p.status]))
  const all = board ?? []
  const issued = all.reduce((sum, r) => sum + r.issued, 0)
  const redeemed = redeemedCount ?? 0
  const capUsed = issued + redeemed
  const passCount = all.filter((r) => passOf.has(r.rrpp_id)).length
  const enabledCount = all.filter((r) => r.enabled).length
  const rows = all.filter((r) => {
    if (view === 'mios' && r.manager_id !== me.id) return false
    if (view === 'sin' && r.manager_id) return false
    if (UUID_RE.test(view) && r.manager_id !== view) return false
    if (state === 'sin' && r.enabled) return false
    if (state === 'habilitados' && !r.enabled) return false
    if (q && ![r.full_name, r.email, r.phone].some((v) => v?.toLowerCase().includes(q))) return false
    return true
  })
  const pending = rows.filter((r) => !r.enabled)
  const cap = event.rrpp_total_cap
  const capPct = cap ? Math.min(100, Math.round((capUsed / cap) * 100)) : 0
  const when = `${formatShortDay(event.starts_at)} ${formatTime(event.starts_at)} h`
  const base = `/panel/eventos/${event.id}/rrpp`
  const qrList = `/panel/eventos/${event.id}/vendidas?vista=qr`
  const filtered = view !== 'mios' || state !== 'todos' || Boolean(q)

  return (
    <>
      <section className="pn-panel fe-cap" aria-labelledby="h-cupo">
        <div className="fe-cap-top">
          <div className="fe-cap-main">
            <h2 id="h-cupo" className="pn-panel-title">QR sin cargo en esta fecha</h2>
            <p className="fe-cap-figure">
              <span className="fe-cap-big pn-num">{capUsed.toLocaleString('es-AR')}</span>
              <span className="pn-muted">{cap != null ? `de ${cap.toLocaleString('es-AR')} del tope` : 'sin tope'}</span>
            </p>
          </div>
          <dl className="fe-cap-facts">
            <div>
              <dt>Pases de RRPP</dt>
              <dd className="pn-num">{passCount}</dd>
            </div>
            <div>
              <dt>Invitados</dt>
              <dd className="pn-num">{issued - passCount}</dd>
            </div>
            {redeemed > 0 && (
              <div>
                <dt>Canjeadas con puntos</dt>
                <dd className="pn-num">{redeemed}</dd>
              </div>
            )}
            <div>
              <dt>Habilitados</dt>
              <dd className="pn-num">
                {enabledCount} de {all.length}
              </dd>
            </div>
          </dl>
        </div>
        {cap != null && (
          <div className="fe-meter is-lg" aria-hidden="true">
            <span className={capPct >= 90 ? 'is-warn' : 'is-rrpp'} style={{ width: `${capPct}%` }} />
          </div>
        )}
        <p className="pn-muted pn-small">
          Cada RRPP habilitado tiene {event.rrpp_invite_quota} QR, incluido su pase, que se le crea al habilitarlo. Habilitalos
          después de la primera difusión. El tope y el cupo se cambian en{' '}
          <Link href={`/panel/eventos/${event.id}/editar`} className="pn-link">Editar</Link>.
        </p>
        <Link href={`${qrList}&origen=rrpp`} className="pn-link pn-small fe-self-start">Ver los QR de los invitados</Link>
      </section>

      <section className="pn-panel is-flush" aria-labelledby="h-rrpp">
        <div className="pn-panel-head">
          <div>
            <h2 id="h-rrpp" className="pn-panel-title">RRPP</h2>
            <p className="pn-panel-note">{rows.length} en la lista</p>
          </div>
          {pending.length > 0 && (
            <ActionForm action={setRrppAccess} success={pending.length === 1 ? 'RRPP habilitado' : `${pending.length} RRPP habilitados`}>
              <input type="hidden" name="eventId" value={event.id} />
              <input type="hidden" name="ids" value={pending.map((r) => r.rrpp_id).join(',')} />
              <input type="hidden" name="enabled" value="1" />
              <ConfirmSubmit
                message={`¿Habilitar a ${pending.length === 1 ? 'este RRPP' : `los ${pending.length} RRPP de la lista`}? A cada uno se le crea su pase.`}
                className="pn-btn is-sm"
              >
                {pending.length === 1 ? 'Habilitar al que se ve' : `Habilitar a los ${pending.length} que se ven`}
              </ConfirmSubmit>
            </ActionForm>
          )}
        </div>

        <Form action={base} className="fe-filters" role="search" aria-label="Filtrar RRPP">
          <label className="pn-field fe-filter-grow">
            <span>Buscar</span>
            <input name="q" type="search" placeholder="Nombre, email o celular" defaultValue={rawQ} maxLength={60} />
          </label>
          <label className="pn-field">
            <span>A cargo de</span>
            <select name="ver" defaultValue={view}>
              <option value="mios">Mis RRPP</option>
              <option value="todos">Todos</option>
              <option value="sin">Sin organizador</option>
              {organizers
                .filter((o) => o.id !== me.id)
                .map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
            </select>
          </label>
          <label className="pn-field">
            <span>Estado</span>
            <select name="estado" defaultValue={state}>
              {Object.entries(STATES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="pn-btn is-secondary">Filtrar</button>
        </Form>

        {error && <p className="pn-error fe-filter-note" role="alert">No se pudo cargar la lista. Recargá la página.</p>}

        {rows.length === 0 ? (
          all.length === 0 && !error ? (
            <div className="pn-empty">
              <p>Todavía no hay RRPP cargados: sumalos desde la sección RRPP del panel.</p>
              <Link href="/panel/rrpp" className="pn-btn is-sm">Ir a RRPP</Link>
            </div>
          ) : (
            <div className="pn-empty">
              <p>
                {view === 'mios' && !filtered
                  ? 'No tenés RRPP a cargo: mirá todos o asignate algunos en la sección RRPP.'
                  : 'No hay RRPP con ese filtro: probá con otro o mirá todos.'}
              </p>
              <Link href={`${base}?ver=todos`} className="pn-btn is-secondary is-sm">Ver todos</Link>
            </div>
          )
        ) : (
          <div className="pn-table-wrap">
            <table className="pn-table is-stack">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">A cargo de</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="is-num">QR entregados</th>
                  <th scope="col" className="is-num">Ya entraron</th>
                  <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const name = r.full_name || 'Sin nombre'
                  const quota = event.rrpp_invite_quota + r.extra
                  const hasPass = passOf.has(r.rrpp_id)
                  const guests = Math.max(0, r.issued - (hasPass ? 1 : 0))
                  const notify = r.phone
                    ? whatsappLink(
                        r.phone,
                        `¡Hola ${firstName(r.full_name) || ''}! Ya tenés habilitados tus ${quota} QR para ${event.name} (${when}). Entrá a ${origin}/rrpp/${event.id} para regalarlos. Tu QR propio ya está en tu cuenta.`,
                      )
                    : null
                  return (
                    <tr key={r.rrpp_id}>
                      <td>
                        <span className="fe-strong">{name}</span>
                        {r.phone && <span className="pn-cell-sub">{r.phone}</span>}
                        {r.email && <span className="pn-cell-sub">{r.email}</span>}
                      </td>
                      <td data-label="A cargo de">{r.manager_name || <span className="pn-muted">Sin organizador</span>}</td>
                      <td data-label="Estado">
                        <span className={`pn-chip${r.enabled ? ' is-ok' : ''}`}>{r.enabled ? 'Habilitado' : 'Sin habilitar'}</span>
                      </td>
                      <td data-label="QR entregados" className="is-num">
                        {r.enabled || r.issued > 0 ? (
                          <Link href={`${qrList}&rrpp=${r.rrpp_id}`} className="pn-row-link" title={`Ver los QR de ${name}`}>
                            {r.enabled ? `${r.issued} de ${quota}` : r.issued}
                          </Link>
                        ) : (
                          <span className="pn-muted">—</span>
                        )}
                        {r.issued > 0 && (
                          <span className="pn-cell-sub">
                            {hasPass ? `Su pase y ${plural(guests, 'invitado', 'invitados')}` : plural(guests, 'invitado', 'invitados')}
                          </span>
                        )}
                        {r.extra > 0 && <span className="pn-cell-sub">+{r.extra} QR extra</span>}
                      </td>
                      <td data-label="Ya entraron" className="is-num">{r.used}</td>
                      <td className="fe-actions-cell">
                        <div className="fe-row-actions">
                          <ActionForm action={setRrppAccess} success={r.enabled ? `${name} deshabilitado` : `${name} habilitado`}>
                            <input type="hidden" name="eventId" value={event.id} />
                            <input type="hidden" name="ids" value={r.rrpp_id} />
                            <input type="hidden" name="enabled" value={r.enabled ? '0' : '1'} />
                            {r.enabled ? (
                              <ConfirmSubmit
                                message={`¿Deshabilitar a ${name}? Se anula su pase si no lo usó. Los QR que ya regaló siguen valiendo (podés anularlos desde sus QR).`}
                                className="pn-btn is-ghost is-sm"
                              >
                                Deshabilitar
                              </ConfirmSubmit>
                            ) : (
                              <button type="submit" className="pn-btn is-sm">Habilitar</button>
                            )}
                          </ActionForm>
                          {r.enabled && (
                            <>
                              <ActionForm action={setRrppExtra} success={`QR extra sumado a ${name}`}>
                                <input type="hidden" name="eventId" value={event.id} />
                                <input type="hidden" name="id" value={r.rrpp_id} />
                                <input type="hidden" name="extra" value={r.extra + 1} />
                                <button type="submit" className="pn-btn is-secondary is-sm" disabled={r.extra >= 50}>+1 QR</button>
                              </ActionForm>
                              {r.extra > 0 && (
                                <ActionForm action={setRrppExtra} success={`QR extra quitado a ${name}`}>
                                  <input type="hidden" name="eventId" value={event.id} />
                                  <input type="hidden" name="id" value={r.rrpp_id} />
                                  <input type="hidden" name="extra" value={r.extra - 1} />
                                  <button type="submit" className="pn-btn is-ghost is-sm">−1 QR</button>
                                </ActionForm>
                              )}
                              {notify && (
                                <a href={notify} target="_blank" rel="noopener noreferrer" className="pn-btn is-ghost is-sm">Avisar</a>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
