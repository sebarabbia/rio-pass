import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { InvitationForm } from '@/components/InvitationForm'
import { formatShortNight, formatTime } from '@/lib/format'
import { getOrganizers } from '@/lib/organizer'
import { requireStaff } from '@/lib/panel'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { CourtesyHistory } from './CourtesyHistory'
import { DeliverQrs } from './DeliverQrs'
import { findGuests } from './find-guests'
import { searchGuests } from './guests'
import { getCourtesies, getFreeTickets, getRrpps, type Rrpp } from './people'
import { RrppRow } from './RrppRow'
import { StoryBoard, StoryCounts } from './StoryChecks'

export const metadata: Metadata = { title: 'Cortesías (RRPP)' }

type Props = PageProps<'/panel/eventos/[id]/cortesias'>

const UUID_RE = /^[0-9a-f-]{36}$/
const STATES = { todos: 'Todos', con: 'Con QRs', sin: 'Sin QRs' } as const
type State = keyof typeof STATES

export default function CourtesiesPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando cortesías…" />}>
      <Courtesies {...props} />
    </Suspense>
  )
}

const inState = (r: Rrpp, state: State) => state === 'todos' || r.enabled === (state === 'con')

function inView(r: Rrpp, view: string, me: string) {
  if (view === 'todos') return true
  if (view === 'sin') return !r.managerId
  return r.managerId === (view === 'mios' ? me : view)
}

async function Courtesies({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(id)) notFound()
  const me = await requireStaff(`/panel/eventos/${id}/cortesias`)

  // Los links viejos de "Invitaciones" filtraban la lista de QR, que ahora está en Ventas.
  if (typeof query.origen === 'string' || typeof query.rrpp === 'string') {
    const legacy = new URLSearchParams({ vista: 'qr' })
    for (const key of ['q', 'origen', 'rrpp']) {
      const value = query[key]
      if (typeof value === 'string' && value) legacy.set(key, value)
    }
    redirect(`/panel/eventos/${id}/vendidas?${legacy.toString()}`)
  }

  const state: State = typeof query.estado === 'string' && Object.hasOwn(STATES, query.estado) ? (query.estado as State) : 'todos'
  const rawQ = typeof query.q === 'string' ? query.q.slice(0, 60) : ''
  const q = rawQ.trim().toLowerCase()

  const supabase = await createClient()
  const [{ data: event }, free, { data: board, error: boardError }, organizers, origin, { count: redeemed }] = await Promise.all([
    supabase
      .from('events')
      .select('id, name, starts_at, is_test, rrpp_invite_quota, rrpp_total_cap, ticket_types(id, name, sort_order, is_active)')
      .eq('id', id)
      .maybeSingle(),
    getFreeTickets(supabase, id),
    supabase.rpc('event_rrpp_board', { _event_id: id }),
    getOrganizers(supabase),
    getOrigin(),
    // Las entradas canjeadas con puntos comparten el tope con los QR de RRPP.
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('event_id', id).eq('kind', 'premio').neq('status', 'anulado'),
  ])
  if (!event) notFound()

  const all = board ?? []
  const failed = Boolean(free.error || boardError)
  const rrpps = getRrpps(all, free.tickets, event.rrpp_invite_quota)
  const courtesies = getCourtesies(free.tickets, all)

  // Se abre en «Los míos»; quien no tiene ninguno a cargo ve todos, y no una lista vacía.
  const view = typeof query.ver === 'string' && query.ver ? query.ver : all.some((r) => r.manager_id === me.id) ? 'mios' : 'todos'
  const seen = rrpps.filter((r) => inView(r, view, me.id))
  const rows = seen.filter(
    (r) => inState(r, state) && (!q || [r.name, r.email, r.phone, ...r.qrs.flatMap((qr) => [qr.name, qr.email])].some((v) => v?.toLowerCase().includes(q))),
  )
  const pending = rows.filter((r) => !r.enabled)
  const marked = all.flatMap((r) => [...(r.story_1 ? [`${r.rrpp_id}:1`] : []), ...(r.story_2 ? [`${r.rrpp_id}:2`] : [])])
  const capUsed = free.tickets.filter((t) => t.rrpp_id && t.status !== 'anulado').length + (redeemed ?? 0)
  const cap = event.rrpp_total_cap
  const defaultQuantity = Math.max(1, event.rrpp_invite_quota)

  // Para el desplegable del nombre: los RRPP primero y después los demás. Los que no entran acá aparecen al escribir.
  const guests = [
    ...all.flatMap((r) => (r.full_name && r.email ? [{ id: r.rrpp_id, name: r.full_name, email: r.email, phone: r.phone, rrpp: true }] : [])),
    ...(await findGuests(supabase, event.is_test)).filter((g) => !g.rrpp),
  ]
  const sectors = event.ticket_types
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'es'))
  const when = `${formatShortNight(event.starts_at)} ${formatTime(event.starts_at)} h`
  const base = `/panel/eventos/${event.id}/cortesias`

  return (
    <>
      <div className="fe-top">
        <section className="pn-panel fe-inv fe-send" aria-labelledby="h-enviar">
          <div className="pn-panel-head">
            <h2 id="h-enviar" className="pn-panel-title">Enviar una cortesía</h2>
          </div>
          {/* Fecha secreta: los mensajes a los invitados usan el nombre público ("Fecha secreta"). */}
          <InvitationForm eventId={event.id} eventName={event.name} when={when} origin={origin} sectors={sectors} people={guests} search={searchGuests.bind(null, event.is_test)} />
        </section>
        <CourtesyHistory rows={courtesies} event={{ id: event.id, name: event.name }} when={when} origin={origin} />
      </div>

      <section id="rrpp" className="pn-panel is-flush" aria-labelledby="h-rrpp">
        <div className="pn-panel-head">
          <h2 id="h-rrpp" className="pn-panel-title">RRPP</h2>
          <ul className="fe-counts" aria-label="Qué RRPP ver">
            {(Object.keys(STATES) as State[]).map((s) => (
              <li key={s}>
                <Link href={`${base}?${new URLSearchParams({ estado: s, ver: view })}`} aria-current={s === state ? 'true' : undefined} scroll={false}>
                  {STATES[s]} <span className="pn-num">{seen.filter((r) => inState(r, s)).length}</span>
                </Link>
              </li>
            ))}
          </ul>
          {pending.length > 0 && (
            <DeliverQrs eventId={event.id} ids={pending.map((r) => r.id)} name={pending[0].name} initial={defaultQuantity} className="pn-btn is-secondary is-sm">
              {pending.length === 1 ? 'Entregar QRs al que falta' : `Entregar QRs a los ${pending.length} que faltan`}
            </DeliverQrs>
          )}
        </div>

        <Form action={base} className="fe-filters" role="search" aria-label="Buscar RRPP" scroll={false}>
          <input type="hidden" name="estado" value={state} />
          <label className="pn-field fe-filter-grow">
            <span>Buscar</span>
            <input name="q" type="search" placeholder="Nombre, email o celular" defaultValue={rawQ} maxLength={60} />
          </label>
          <label className="pn-field">
            <span>A cargo de</span>
            <select key={view} name="ver" defaultValue={view}>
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
          <button type="submit" className="pn-btn is-secondary">Filtrar</button>
        </Form>

        <p className="fe-filter-note">
          <strong className="pn-num">{capUsed.toLocaleString('es-AR')}</strong> {cap != null ? `de ${cap.toLocaleString('es-AR')} QR de RRPP` : 'QR de RRPP, sin tope'}
          {redeemed ? ` (${redeemed} por puntos)` : ''}.{' '}
          <Link href={`/panel/eventos/${event.id}/editar#quota`} className="pn-link">Cambiar cupo y tope</Link>
        </p>

        {failed && <p className="pn-error fe-filter-note" role="alert">No se pudo cargar todo. Recargá la página.</p>}

        {rows.length === 0 ? (
          !failed &&
          (all.length === 0 ? (
            <div className="pn-empty">
              <p>Todavía no hay RRPP cargados.</p>
              <Link href="/panel/rrpp" className="pn-btn is-secondary is-sm">Ir a RRPP</Link>
            </div>
          ) : (
            <div className="pn-empty">
              <p>No hay RRPP con ese filtro.</p>
              <Link href={`${base}?ver=todos`} className="pn-btn is-secondary is-sm" scroll={false}>Ver todos</Link>
            </div>
          ))
        ) : (
          <StoryBoard eventId={event.id} ids={rows.map((r) => r.id)} initial={marked}>
            <div className="pn-table-wrap">
              <table className="pn-table is-stack fe-people">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">A cargo de</th>
                    <th scope="col" className="is-tight fe-control" title="Historias subidas">
                      Control
                      <StoryCounts />
                    </th>
                    <th scope="col" className="is-num">QR</th>
                    <th scope="col" className="is-num">Ya entraron</th>
                    <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <RrppRow key={r.id} rrpp={r} event={{ id: event.id, name: event.name }} when={when} origin={origin} defaultQuantity={defaultQuantity} />
                  ))}
                </tbody>
              </table>
            </div>
          </StoryBoard>
        )}
      </section>
    </>
  )
}
