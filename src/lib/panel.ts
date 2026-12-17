import 'server-only'
import { redirect } from 'next/navigation'
import { getCurrentUser, hasRole, type CurrentUser } from '@/lib/auth'

/** Qué parte de /panel puede usar una cuenta: todo (organizador), solo la puerta (acreditador) o nada. */
export type PanelAccess = 'organizador' | 'puerta' | null

export function panelAccess(user: CurrentUser | null): PanelAccess {
  if (hasRole(user, 'organizador')) return 'organizador'
  if (hasRole(user, 'acreditador')) return 'puerta'
  return null
}

/** Adónde va cada cuenta al entrar a /panel. */
export function panelHome(access: PanelAccess) {
  if (access === 'organizador') return '/panel/eventos'
  if (access === 'puerta') return '/panel/puerta'
  return '/panel/sin-acceso'
}

/**
 * Exige sesión y permiso para una página de /panel. Sin sesión manda al ingreso del
 * panel (y vuelve a `next`); un acreditador que abre una página de organizador va a
 * la puerta, y una cuenta sin rol de staff ve la pantalla de "sin acceso".
 * Lee cookies: llamarlo dentro de un <Suspense>.
 */
export async function requireStaff(next: string, need: 'organizador' | 'puerta' = 'organizador'): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect(`/panel/ingresar?next=${encodeURIComponent(next)}`)
  const access = panelAccess(user)
  if (need === 'organizador' && access !== 'organizador') redirect(panelHome(access))
  if (need === 'puerta' && !access) redirect(panelHome(access))
  return user
}
