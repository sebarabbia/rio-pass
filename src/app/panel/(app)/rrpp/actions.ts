'use server'

import { revalidatePath } from 'next/cache'
import { bulkCreateRrpp, type BulkResult, type Person } from '@/lib/accounts'
import { requireOrganizer } from '@/lib/organizer'

const UUID_RE = /^[0-9a-f-]{36}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const PROFILE_ERRORS: Record<string, string> = {
  no_podes_quitarte: 'No podés quitarte tu propio perfil de organizador.',
  usuario_inexistente: 'Esa persona ya no existe.',
}

/** Alta masiva de RRPP (la pantalla manda de a tandas de hasta 60). */
export async function bulkAddRrpp(people: Person[], managerId: string): Promise<BulkResult[]> {
  const supabase = await requireOrganizer()
  if (!UUID_RE.test(managerId)) throw new Error('Elegí el organizador responsable.')
  const rows = people
    .slice(0, 60)
    .map((p) => ({
      email: String(p.email ?? '').trim().toLowerCase(),
      full_name: String(p.full_name ?? '').trim().slice(0, 80),
      phone: p.phone ? String(p.phone).trim().slice(0, 30) : null,
    }))
    .filter((p) => EMAIL_RE.test(p.email))
  if (rows.length === 0) return []
  const results = await bulkCreateRrpp(supabase, rows, managerId)
  revalidatePath('/panel/rrpp')
  revalidatePath('/panel/usuarios')
  return results
}

/** Cambia el organizador a cargo de un RRPP (vacío = sin organizador). */
export async function setRrppManager(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const managerId = String(formData.get('managerId') ?? '')
  if (!UUID_RE.test(id) || (managerId && !UUID_RE.test(managerId))) return { error: 'Faltan datos. Recargá la página.' }
  const { error } = await supabase.rpc('set_rrpp_manager', { _rrpp_ids: [id], _manager_id: managerId || null })
  if (error) return { error: 'No se pudo cambiar el organizador.' }
  revalidatePath('/panel/rrpp')
  return {}
}

/** Saca a alguien de RRPP (queda como cliente; sus QR y puntos siguen). */
export async function removeRrpp(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Faltan datos. Recargá la página.' }
  const { error } = await supabase.rpc('set_user_profile', { _user_id: id, _profile: 'cliente' })
  if (error) return { error: PROFILE_ERRORS[error.message] ?? 'No se pudo sacar de RRPP.' }
  revalidatePath('/panel/rrpp')
  revalidatePath('/panel/usuarios')
  return {}
}

/** Cambia el link de inscripción del organizador: el anterior deja de andar. */
export async function resetRrppLink(): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const { error } = await supabase.rpc('reset_rrpp_link')
  if (error) return { error: 'No se pudo cambiar el link. Probá de nuevo.' }
  revalidatePath('/panel/rrpp')
  return {}
}
