import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { getOrganizers } from '@/lib/organizer'
import { requireStaff } from '@/lib/panel'
import { getOrigin } from '@/lib/site'
import { createClient } from '@/lib/supabase/server'
import { removeRrpp, setRrppManager } from './actions'
import { BulkRrppForm } from './BulkRrppForm'
import { JoinLink } from './JoinLink'

export const metadata: Metadata = { title: 'RRPP' }

const LIMIT = 400
const count = new Intl.NumberFormat('es-AR')

type Props = PageProps<'/panel/rrpp'>

export default function RrppDirectoryPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando RRPP…" />}>
      <RrppDirectory {...props} />
    </Suspense>
  )
}

async function RrppDirectory({ searchParams }: Props) {
  const me = await requireStaff('/panel/rrpp')

  const params = await searchParams
  const asked = typeof params.ver === 'string' && (['mios', 'todos', 'sin'].includes(params.ver) || /^[0-9a-f-]{36}$/.test(params.ver)) ? params.ver : null
  const rawQ = typeof params.q === 'string' ? params.q : ''
  // Se sacan caracteres que tienen significado en los filtros de la API.
  const q = rawQ.replace(/[,()%*\\]/g, ' ').trim().replace(/^@/, '').slice(0, 60)

  const supabase = await createClient()
  // Por defecto, cada organizador ve su grupo; quien no tiene ninguno a cargo ve todos, y no una lista vacía.
  let view = asked ?? 'mios'
  if (!asked) {
    const { count: mine } = await supabase
      .from('profiles')
      .select('id, user_roles!user_roles_user_id_fkey!inner(role)', { count: 'exact', head: true })
      .eq('user_roles.role', 'rrpp')
      .eq('is_test', false)
      .eq('manager_id', me.id)
    if (mine === 0) view = 'todos'
  }
  let query = supabase
    .from('profiles')
    .select('id, full_name, email, phone, instagram, manager_id, user_roles!user_roles_user_id_fkey!inner(role)')
    .eq('user_roles.role', 'rrpp')
    // Los RRPP de la fecha de prueba se ven solo en esa fecha.
    .eq('is_test', false)
    .order('full_name')
    .limit(LIMIT)
  if (view === 'mios') query = query.eq('manager_id', me.id)
  else if (view === 'sin') query = query.is('manager_id', null)
  else if (view !== 'todos') query = query.eq('manager_id', view)
  if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,instagram.ilike.%${q}%`)

  const [{ data: rrpps, error }, organizers, { count: total }, origin, { data: joinCode }] = await Promise.all([
    query,
    getOrganizers(supabase),
    supabase
      .from('profiles')
      .select('id, user_roles!user_roles_user_id_fkey!inner(role)', { count: 'exact', head: true })
      .eq('user_roles.role', 'rrpp')
      .eq('is_test', false),
    getOrigin(),
    supabase.rpc('my_rrpp_link'),
  ])
  const orgName = new Map(organizers.map((o) => [o.id, o.name]))
  const listTitle =
    view === 'mios'
      ? 'Mis RRPP'
      : view === 'todos'
        ? 'Todos los RRPP'
        : view === 'sin'
          ? 'RRPP sin organizador'
          : `RRPP de ${orgName.get(view) ?? 'otro organizador'}`

  return (
    <>
      <header className="pn-head">
        <div className="pn-stack gn-head-text">
          <h1 className="pn-title">
            RRPP <span className="gn-title-count">{count.format(total ?? 0)}</span>
          </h1>
          <p className="pn-sub">Los QRs se entregan en cada fecha.</p>
        </div>
      </header>

      {joinCode && <JoinLink link={`${origin}/sumate/${joinCode}`} />}

      <details className="pn-panel gn-disclosure" open={(total ?? 0) === 0}>
        <summary>
          <span className="gn-disclosure-title">Cargar RRPP</span>
          <span className="pn-muted pn-small">Con un Excel o pegando la lista</span>
        </summary>
        <BulkRrppForm organizers={organizers} me={me.id} />
      </details>

      <form className="gn-filters" role="search" aria-label="Buscar RRPP">
        <input name="q" type="search" placeholder="Buscar por nombre, email, celular o Instagram" defaultValue={rawQ} aria-label="Buscar por nombre, email, celular o Instagram" />
        <select name="ver" defaultValue={view} aria-label="Qué RRPP ver">
          <option value="mios">Mis RRPP</option>
          <option value="todos">Todos</option>
          <option value="sin">Sin organizador</option>
          {organizers
            .filter((o) => o.id !== me.id)
            .map((o) => (
              <option key={o.id} value={o.id}>
                De {o.name}
              </option>
            ))}
        </select>
        <button type="submit" className="pn-btn is-secondary">
          Ver
        </button>
      </form>

      {error && (
        <p className="pn-error" role="alert">
          No se pudieron cargar los RRPP: {error.message}
        </p>
      )}

      <section className="pn-panel is-flush" aria-labelledby="h-rrpp-list">
        <div className="pn-panel-head">
          <h2 id="h-rrpp-list" className="pn-panel-title">
            {listTitle}
          </h2>
          {rrpps && rrpps.length > 0 && (
            <p className="pn-panel-note">
              {rrpps.length === LIMIT ? `Los primeros ${LIMIT}` : `${count.format(rrpps.length)} en la lista`}
            </p>
          )}
        </div>

        {!rrpps?.length ? (
          !error && (
            <div className="pn-empty">
              <p>
                {q
                  ? 'No encontramos a nadie con esa búsqueda.'
                  : view === 'mios'
                    ? 'No tenés RRPP a cargo.'
                    : view === 'todos'
                      ? 'Todavía no hay RRPP: cargalos con “Cargar RRPP”.'
                      : 'No hay RRPP con ese filtro.'}
              </p>
              {view !== 'todos' || q ? (
                <Link href="/panel/rrpp?ver=todos" className="pn-btn is-secondary">
                  Ver todos
                </Link>
              ) : null}
            </div>
          )
        ) : (
          <div className="pn-table-wrap">
            <table className="pn-table is-stack gn-rrpp">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Email</th>
                  <th scope="col">Teléfono</th>
                  <th scope="col">A cargo de</th>
                  <th scope="col" className="is-tight">
                    <span className="gn-sr">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rrpps.map((r) => {
                  const name = r.full_name || 'Sin nombre'
                  // Si el responsable dejó de ser organizador, igual se muestra en el selector.
                  const unknownManager = r.manager_id && !orgName.has(r.manager_id) ? r.manager_id : null
                  return (
                    <tr key={r.id}>
                      <td>
                        <span className="gn-name">{name}</span>
                        {r.instagram && (
                          <a href={`https://www.instagram.com/${r.instagram}/`} target="_blank" rel="noreferrer" className="pn-link pn-small gn-instagram">
                            @{r.instagram}
                          </a>
                        )}
                      </td>
                      <td className="gn-break gn-soft">
                        {r.email || <span className="pn-muted">Sin email</span>}
                      </td>
                      <td className={`gn-nowrap gn-soft${r.phone ? '' : ' gn-none'}`}>
                        {r.phone || <span className="pn-muted">Sin teléfono</span>}
                      </td>
                      <td className="gn-rrpp-manager" data-label="A cargo de">
                        <ActionForm action={setRrppManager} success={`Organizador de ${name} guardado`} className="gn-inline-form">
                          <input type="hidden" name="id" value={r.id} />
                          <select name="managerId" defaultValue={r.manager_id ?? ''} aria-label={`Organizador a cargo de ${name}`}>
                            <option value="">Sin organizador</option>
                            {unknownManager && <option value={unknownManager}>Otro (ya no es organizador)</option>}
                            {organizers.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                                {o.id === me.id ? ' (vos)' : ''}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="pn-btn is-secondary is-sm">
                            Guardar
                          </button>
                        </ActionForm>
                      </td>
                      <td className="is-tight gn-rrpp-quit">
                        <ActionForm action={removeRrpp} success={`${name} ya no es RRPP`}>
                          <input type="hidden" name="id" value={r.id} />
                          <ConfirmSubmit
                            message={`¿Sacar a ${r.full_name || 'esta persona'} de RRPP? Queda como cliente: sus QR y puntos siguen.`}
                            className="pn-btn is-danger is-sm"
                          >
                            Quitar de RRPP
                          </ConfirmSubmit>
                        </ActionForm>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {rrpps && rrpps.length === LIMIT && (
        <p className="pn-notice is-info">Se muestran los primeros {LIMIT}: para encontrar a alguien, buscalo.</p>
      )}

      <p className="pn-muted pn-small">
        ¿Alguien no puede entrar? Pasale este link para que elija su contraseña:{' '}
        {/* Con el sitio entero: es para mandárselo, y desde el panel la dirección puede ser otra. */}
        <a href={`${origin}/activar`} className="pn-link">
          /activar
        </a>
      </p>
    </>
  )
}
