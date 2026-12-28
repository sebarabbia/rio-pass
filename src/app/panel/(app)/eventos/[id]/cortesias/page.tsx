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
import { DeliverQrs } from './DeliverQrs'
import { getSentTickets, groupPeople, type Person } from './people'
import { PersonRow } from './PersonRow'
import { StoryBoard, StoryCounts } from './StoryChecks'

export const metadata: Metadata = { title: 'Cortesías (RRPP)' }

type Props = PageProps<'/panel/eventos/[id]/cortesias'>

const UUID_RE = /^[0-9a-f-]{36}$/
const LIMIT = 300
const STATES = { enviados: 'Enviados', cortesias: 'Cortesías', rrpp: 'RRPP', sin: 'RRPP sin QRs' } as const
type State = keyof typeof STATES

export default function CourtesiesPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando cortesías…" />}>
      <Courtesies {...props} />
    </Suspense>
  )
}

function inState(p: Person, state: State) {
  if (state === 'rrpp') return p.rrpp !== null
  if (state === 'sin') return p.rrpp !== null && p.rrpp.active && !p.rrpp.enabled
  if (state === 'cortesias') return p.qrs.some((qr) => qr.type === 'cortesia')
  return p.qrs.length > 0
}

/** De quién es: el organizador a cargo del RRPP o quien mandó la cortesía. En las listas de RRPP, solo quien está
 *  a cargo: si no, «Entregar QRs a los que se ven» le daría a un RRPP de otro por haberle mandado una cortesía. */
function inView(p: Person, view: string, me: string, state: State) {
  if (view === 'todos') return true
  if (view === 'sin') return p.rrpp !== null && !p.rrpp.managerId
  const id = view === 'mios' ? me : view
  return p.rrpp?.managerId === id || (state !== 'rrpp' && state !== 'sin' && p.issuers.some((i) => i.id === id))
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

  const state: State = typeof query.estado === 'string' && Object.hasOwn(STATES, query.estado) ? (query.estado as State) : 'enviados'
  const rawQ = typeof query.q === 'string' ? query.q.slice(0, 60) : ''
  const q = rawQ.trim().toLowerCase()

  const supabase = await createClient()
  const [{ data: event }, sent, { data: board, error: boardError }, organizers, origin, { count: redeemed }] = await Promise.all([
    supabase
      .from('events')
      .select('id, name, starts_at, rrpp_invite_quota, rrpp_total_cap, ticket_types(id, name, sort_order, is_active)')
      .eq('id', id)
      .maybeSingle(),
    getSentTickets(supabase, id),
    supabase.rpc('event_rrpp_board', { _event_id: id }),
    getOrganizers(supabase),
    getOrigin(),
    // Las entradas canjeadas con puntos comparten el tope con los QR de RRPP.
    supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('event_id', id).eq('kind', 'premio').neq('status', 'anulado'),
  ])
  if (!event) notFound()

  const rrpps = board ?? []
  const failed = Boolean(sent.error || boardError)
  const people = groupPeople(sent.tickets, rrpps, event.rrpp_invite_quota)

  // Lo enviado se ve completo. Los RRPP se abren en «Los míos»; quien no tiene ninguno a cargo ve todos.
  const hasMine = rrpps.some((r) => r.manager_id === me.id)
  const defaultView = (s: State) => ((s === 'rrpp' || s === 'sin') && hasMine ? 'mios' : 'todos')
  const view = typeof query.ver === 'string' && query.ver ? query.ver : defaultView(state)

  const found = people.filter(
    (p) =>
      inState(p, state) &&
      inView(p, view, me.id, state) &&
      (!q || [p.name, p.email, p.phone, ...p.qrs.flatMap((qr) => [qr.name, qr.email])].some((v) => v?.toLowerCase().includes(q))),
  )
  // Lo último que se mandó, arriba. Los RRPP, por nombre.
  if (state === 'enviados' || state === 'cortesias') found.sort((a, b) => b.last.localeCompare(a.last))
  else found.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const rows = found.slice(0, LIMIT)

  const showRrpp = state === 'rrpp' || state === 'sin'
  const showControl = state !== 'cortesias'
  const pending = showRrpp ? rows.filter((p) => p.rrpp?.active && !p.rrpp.enabled) : []
  const marked = rrpps.flatMap((r) => [...(r.story_1 ? [`${r.rrpp_id}:1`] : []), ...(r.story_2 ? [`${r.rrpp_id}:2`] : [])])
  const storyIds = rows.flatMap((p) => (p.rrpp?.active ? [p.rrpp.id] : []))
  const capUsed = sent.tickets.filter((t) => t.rrpp_id).length + (redeemed ?? 0)
  const cap = event.rrpp_total_cap
  const defaultQuantity = Math.max(1, event.rrpp_invite_quota)

  // Para completar los datos al escribir el nombre de un RRPP.
  const suggestions = rrpps.flatMap((r) => (r.full_name && r.email ? [{ id: r.rrpp_id, name: r.full_name, email: r.email, phone: r.phone }] : []))
  const sectors = event.ticket_types
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'es'))
  const when = `${formatShortNight(event.starts_at)} ${formatTime(event.starts_at)} h`
  const base = `/panel/eventos/${event.id}/cortesias`
  const stateHref = (s: State) => (s === 'enviados' ? base : `${base}?estado=${s}`)

  return (
    <>
      <section className="pn-panel fe-inv fe-send" aria-labelledby="h-enviar">
        <div className="pn-panel-head">
          <h2 id="h-enviar" className="pn-panel-title">Enviar una cortesía</h2>
        </div>
        {/* Fecha secreta: los mensajes a los invitados usan el nombre público ("Fecha secreta"). */}
        <InvitationForm eventId={event.id} eventName={event.name} when={when} origin={origin} sectors={sectors} people={suggestions} />
      </section>

      <section className="pn-panel is-flush fe-inv" aria-labelledby="h-lista">
        <div className="pn-panel-head">
          <h2 id="h-lista" className="fe-sr">Lista</h2>
          <ul className="fe-counts" aria-label="Qué ver">
            {(Object.keys(STATES) as State[]).map((s) => (
              <li key={s}>
                <Link href={stateHref(s)} aria-current={s === state ? 'true' : undefined} scroll={false}>
                  {STATES[s]} <span className="pn-num">{people.filter((p) => inState(p, s) && inView(p, defaultView(s), me.id, s)).length}</span>
                </Link>
              </li>
            ))}
          </ul>
          {pending.length > 0 && (
            <DeliverQrs eventId={event.id} ids={pending.map((p) => p.key)} name={pending[0].name} initial={defaultQuantity}>
              {pending.length === 1 ? 'Entregar QRs al que se ve' : `Entregar QRs a los ${pending.length} que se ven`}
            </DeliverQrs>
          )}
        </div>

        <Form action={base} className="fe-filters" role="search" aria-label="Buscar en la lista" scroll={false}>
          <input type="hidden" name="estado" value={state} />
          <label className="pn-field fe-filter-grow">
            <span>Buscar</span>
            <input name="q" type="search" placeholder="Nombre, email o celular" defaultValue={rawQ} maxLength={60} />
          </label>
          <label className="pn-field">
            <span>Organizador</span>
            {/* La key lo vuelve a montar al cambiar de lista: cada una arranca con su valor. */}
            <select key={`${state}:${view}`} name="ver" defaultValue={view}>
              <option value="todos">Todos</option>
              <option value="mios">Los míos</option>
              {organizers
                .filter((o) => o.id !== me.id)
                .map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              <option value="sin">RRPP sin organizador</option>
            </select>
          </label>
          <button type="submit" className="pn-btn is-secondary">Filtrar</button>
        </Form>

        {showRrpp && (
          <p className="fe-filter-note">
            <strong className="pn-num">{capUsed.toLocaleString('es-AR')}</strong> {cap != null ? `de ${cap.toLocaleString('es-AR')} QR de RRPP` : 'QR de RRPP, sin tope'}
            {redeemed ? ` (${redeemed} por puntos)` : ''}.{' '}
            <Link href={`/panel/eventos/${event.id}/editar#quota`} className="pn-link">Cambiar cupo y tope</Link>
          </p>
        )}

        {failed && <p className="pn-error fe-filter-note" role="alert">No se pudo cargar toda la lista. Recargá la página.</p>}

        {rows.length === 0 ? (
          !failed && <Empty state={state} filtered={Boolean(q) || view !== 'todos'} noRrpp={rrpps.length === 0} all={`${base}?estado=${state}&ver=todos`} />
        ) : (
          <StoryBoard key={event.id} eventId={event.id} ids={storyIds} initial={marked}>
            <div className="pn-table-wrap">
              <table className="pn-table is-stack fe-people">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">Tipo</th>
                    {showControl && (
                      <th scope="col" className="is-tight fe-control" title="Historias subidas">
                        Control
                        <StoryCounts />
                      </th>
                    )}
                    <th scope="col" className="is-num">QR</th>
                    <th scope="col" className="is-num">Ya entraron</th>
                    <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <PersonRow
                      key={p.key}
                      person={p}
                      event={{ id: event.id, name: event.name }}
                      when={when}
                      origin={origin}
                      defaultQuantity={defaultQuantity}
                      showControl={showControl}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </StoryBoard>
        )}
        {found.length > LIMIT && <p className="fe-panel-foot">Se muestran {LIMIT} de {found.length}. Buscá para encontrar a alguien en particular.</p>}
      </section>
    </>
  )
}

function Empty({ state, filtered, noRrpp, all }: { state: State; filtered: boolean; noRrpp: boolean; all: string }) {
  const rrpp = state === 'rrpp' || state === 'sin'
  if (rrpp && noRrpp) {
    return (
      <div className="pn-empty">
        <p>Todavía no hay RRPP cargados.</p>
        <Link href="/panel/rrpp" className="pn-btn is-secondary is-sm">Ir a RRPP</Link>
      </div>
    )
  }
  return (
    <div className="pn-empty">
      <p>{filtered ? 'No hay nadie con ese filtro.' : state === 'sin' ? 'Todos los RRPP tienen sus QRs.' : 'Todavía no enviaste ningún QR.'}</p>
      {filtered && <Link href={all} className="pn-btn is-secondary is-sm" scroll={false}>Ver todos</Link>}
    </div>
  )
}
