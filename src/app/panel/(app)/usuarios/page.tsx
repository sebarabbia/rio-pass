import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { ROLE_LABELS, type AppRole } from '@/lib/auth'
import { TIME_ZONE } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { setProfile } from './actions'

export const metadata: Metadata = { title: 'Usuarios' }

// Cada persona tiene un solo perfil. Todos conservan lo de cliente (QR y puntos).
const PROFILES: AppRole[] = ['cliente', 'rrpp', 'acreditador', 'organizador']
const PROFILE_CHIP: Record<AppRole, string> = { cliente: '', rrpp: 'is-ok', acreditador: 'is-warn', organizador: 'is-dark', barra: 'is-warn' }
const PROFILE_PLURAL: Record<AppRole, string> = {
  cliente: 'Clientes',
  rrpp: 'RRPP',
  acreditador: 'Acreditadores',
  organizador: 'Organizadores',
  barra: 'Barra exprés',
}
const PAGE_SIZE = 50

const count = new Intl.NumberFormat('es-AR')
const dayFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' })
/** "9 dic 2026" */
const shortDate = (iso: string) => dayFormat.format(new Date(iso)).replace(/\./g, '').replace(/ de /g, ' ')

type Props = PageProps<'/panel/usuarios'>

export default function UsersPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando usuarios…" />}>
      <Users searchParams={searchParams} />
    </Suspense>
  )
}

function profileOf(roles: { role: AppRole }[]): AppRole {
  return roles.find((r) => r.role !== 'cliente')?.role ?? 'cliente'
}

async function Users({ searchParams }: { searchParams: Props['searchParams'] }) {
  const me = await requireStaff('/panel/usuarios')

  const params = await searchParams
  const rawQuery = typeof params.q === 'string' ? params.q : ''
  // Se sacan caracteres que tienen significado en los filtros de la API.
  const q = rawQuery.replace(/[,()%*\\]/g, ' ').trim().slice(0, 60)
  const profileFilter = typeof params.rol === 'string' && PROFILES.includes(params.rol as AppRole) ? (params.rol as AppRole) : null
  const page = Math.min(Math.max(Number.parseInt(typeof params.pagina === 'string' ? params.pagina : '1', 10) || 1, 1), 1000)
  const offset = (page - 1) * PAGE_SIZE

  const supabase = await createClient()
  // Con un perfil de staff elegido se filtra por la relación (inner); "cliente" = sin otro perfil.
  let query = supabase
    .from('profiles')
    .select(
      profileFilter && profileFilter !== 'cliente'
        ? 'id, full_name, email, phone, created_at, user_roles!user_roles_user_id_fkey!inner(role)'
        : 'id, full_name, email, phone, created_at, user_roles!user_roles_user_id_fkey(role)',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .order('id')
    .range(offset, offset + PAGE_SIZE - 1)
  if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
  if (profileFilter === 'cliente') {
    const { data: staff } = await supabase.from('user_roles').select('user_id').neq('role', 'cliente')
    const ids = (staff ?? []).map((r) => r.user_id)
    if (ids.length) query = query.not('id', 'in', `(${ids.join(',')})`)
  } else if (profileFilter) {
    query = query.eq('user_roles.role', profileFilter)
  }
  const { data, error: queryError, count: total } = await query
  // Una página más allá de la última (link viejo, filtro que ahora trae menos) no es un error:
  // se muestra vacía, con el link a la primera.
  const error = queryError?.code === 'PGRST103' ? null : queryError
  const users = (data ?? []) as unknown as {
    id: string
    full_name: string | null
    email: string | null
    phone: string | null
    created_at: string
    user_roles: { role: AppRole }[]
  }[]

  const totalCount = total ?? 0
  const pages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const pageHref = (n: number) => {
    const sp = new URLSearchParams()
    if (rawQuery) sp.set('q', rawQuery)
    if (profileFilter) sp.set('rol', profileFilter)
    if (n > 1) sp.set('pagina', String(n))
    const qs = sp.toString()
    return `/panel/usuarios${qs ? `?${qs}` : ''}`
  }

  return (
    <>
      <header className="pn-head">
        <div className="pn-stack gn-head-text">
          <h1 className="pn-title">Usuarios</h1>
          <p className="pn-sub">
            Cada persona tiene un solo perfil. RRPP, acreditadores y organizadores también ven lo de cliente (sus QR y
            puntos). Para cargar muchos RRPP juntos, usá{' '}
            <Link href="/panel/rrpp" className="pn-link">
              RRPP
            </Link>
            .
          </p>
        </div>
      </header>

      <form className="gn-filters" role="search" aria-label="Buscar usuarios">
        <input name="q" type="search" placeholder="Buscar por nombre, email o celular" defaultValue={rawQuery} aria-label="Buscar por nombre, email o celular" />
        <select name="rol" defaultValue={profileFilter ?? ''} aria-label="Filtrar por perfil">
          <option value="">Todos los perfiles</option>
          {PROFILES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <button type="submit" className="pn-btn is-secondary">
          Buscar
        </button>
      </form>

      {error && (
        <p className="pn-error" role="alert">
          No se pudieron cargar los usuarios: {error.message}
        </p>
      )}

      <section className="pn-panel is-flush" aria-labelledby="h-users">
        <div className="pn-panel-head">
          <h2 id="h-users" className="pn-panel-title">
            {profileFilter ? PROFILE_PLURAL[profileFilter] : 'Todas las cuentas'}
          </h2>
          {users.length > 0 && (
            <p className="pn-panel-note">
              {totalCount > users.length
                ? `Del ${count.format(offset + 1)} al ${count.format(offset + users.length)} de ${count.format(totalCount)}`
                : `${count.format(totalCount)} ${totalCount === 1 ? 'persona' : 'personas'}`}
            </p>
          )}
        </div>

        {users.length === 0 ? (
          !error && (
            <div className="pn-empty">
              <p>
                {page > 1
                  ? 'No hay más resultados en esta página: volvé a la primera.'
                  : q || profileFilter
                    ? 'Sin resultados: probá con otra parte del nombre o del email, o sacá el filtro de perfil.'
                    : 'Todavía no hay cuentas: se crean cuando alguien se registra en la web.'}
              </p>
              {(page > 1 || q || profileFilter) && (
                <Link href={page > 1 ? pageHref(1) : '/panel/usuarios'} className="pn-btn is-secondary">
                  {page > 1 ? 'Ir a la primera página' : 'Ver todos'}
                </Link>
              )}
            </div>
          )
        ) : (
          <div className="pn-table-wrap">
            <table className="pn-table is-stack gn-users">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Email</th>
                  <th scope="col">Teléfono</th>
                  <th scope="col">Perfil</th>
                  <th scope="col">Alta</th>
                  <th scope="col" className="is-tight">Puntos</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const profile = profileOf(u.user_roles)
                  const isMe = u.id === me.id
                  const name = u.full_name || 'Sin nombre'
                  return (
                    <tr key={u.id}>
                      <td>
                        <span className="gn-name">{name}</span>
                        {isMe && <span className="pn-cell-sub">Vos</span>}
                      </td>
                      <td className="gn-break" data-label="Email">
                        {u.email || <span className="pn-muted">Sin email</span>}
                      </td>
                      <td className="gn-nowrap" data-label="Teléfono">
                        {u.phone || <span className="pn-muted">Sin teléfono</span>}
                      </td>
                      <td data-label="Perfil">
                        <div className="gn-profile">
                          <span className={`pn-chip ${PROFILE_CHIP[profile]}`}>{ROLE_LABELS[profile]}</span>
                          {isMe ? (
                            <span className="pn-small pn-muted">No podés cambiar el tuyo</span>
                          ) : (
                            <details className="gn-inline-details">
                              <summary>Cambiar</summary>
                              <ActionForm action={setProfile} success={`Perfil de ${name} guardado`} error="No se pudo cambiar el perfil." className="gn-inline-form">
                                <input type="hidden" name="userId" value={u.id} />
                                <select name="profile" defaultValue={profile} aria-label={`Perfil de ${name}`}>
                                  {PROFILES.map((r) => (
                                    <option key={r} value={r}>
                                      {ROLE_LABELS[r]}
                                    </option>
                                  ))}
                                </select>
                                <button type="submit" className="pn-btn is-secondary is-sm">
                                  Guardar
                                </button>
                              </ActionForm>
                            </details>
                          )}
                        </div>
                      </td>
                      <td className="gn-nowrap" data-label="Alta">
                        <time dateTime={u.created_at}>{shortDate(u.created_at)}</time>
                      </td>
                      <td className="is-tight">
                        <Link href={`/panel/puntos/${u.id}`} className="pn-link" aria-label={`Ver puntos de ${name}`}>
                          Ver puntos
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pages > 1 && users.length > 0 && (
        <nav className="gn-pager" aria-label="Páginas de usuarios">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="pn-btn is-secondary is-sm" rel="prev">
              Anterior
            </Link>
          ) : (
            <span className="pn-btn is-secondary is-sm" aria-disabled="true">
              Anterior
            </span>
          )}
          <span className="pn-small pn-muted">
            Página {page} de {pages}
          </span>
          {page < pages ? (
            <Link href={pageHref(page + 1)} className="pn-btn is-secondary is-sm" rel="next">
              Siguiente
            </Link>
          ) : (
            <span className="pn-btn is-secondary is-sm" aria-disabled="true">
              Siguiente
            </span>
          )}
        </nav>
      )}
    </>
  )
}
