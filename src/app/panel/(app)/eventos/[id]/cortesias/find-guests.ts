import 'server-only'
import type { GuestSuggestion } from '@/components/GuestNameInput'
import type { createClient } from '@/lib/supabase/server'

/** Usuarios con email, por nombre. Sin escribir nada, los primeros; escribiendo, los que coinciden. */
export async function findGuests(supabase: Awaited<ReturnType<typeof createClient>>, isTest: boolean, text = ''): Promise<GuestSuggestion[]> {
  let query = supabase
    .from('profiles')
    .select('id, full_name, email, phone, user_roles!user_roles_user_id_fkey(role)')
    .eq('is_test', isTest)
    .not('email', 'is', null)
    .order('full_name')
    .limit(100)
  // Solo letras y números: lo demás tiene significado en los filtros de la API. Las que pueden llevar tilde valen
  // por cualquiera ("gimenez" encuentra a Giménez); el campo después filtra fino.
  const words = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6)
  for (const word of words) {
    const like = word.replace(/[aeioun]/g, '_')
    query = query.or(`full_name.ilike.%${like}%,email.ilike.%${word}%`)
  }
  const { data } = await query
  return (data ?? []).flatMap((p) =>
    p.email ? [{ id: p.id, name: p.full_name || p.email.split('@')[0], email: p.email, phone: p.phone, rrpp: p.user_roles.some((r) => r.role === 'rrpp') }] : [],
  )
}
