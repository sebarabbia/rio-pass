import 'server-only'
import { cache } from 'react'
import type { EntryOption } from '@/components/RewardEntryPicker'
import { getCurrentUser } from '@/lib/auth'
import { getEntryEvents, getMyRewards } from '@/lib/rewards'
import { createClient } from '@/lib/supabase/server'

/**
 * Quién mira y sus puntos. Lo usan varias secciones de /rewards: una sola consulta por request.
 * Con `user` y sin `me`, los puntos no se pudieron cargar: el resto de la página se ve igual.
 */
export const loadMe = cache(async () => {
  const user = await getCurrentUser()
  return { user, me: user ? await getMyRewards().catch(logged) : null }
})

/** Para seguir con el resto de la página: deja el motivo en los registros y devuelve null. */
export function logged(error: unknown) {
  console.error(error)
  return null
}

/**
 * Fechas para canjear una entrada libre, marcando las noches en las que la persona ya tiene
 * un QR: la base no deja emitirle otro, así que se avisa antes de gastar los puntos.
 */
export async function getEntryOptions(userId: string): Promise<EntryOption[]> {
  const events = await getEntryEvents()
  if (events.length === 0) return []
  const supabase = await createClient()
  const { data } = await supabase
    .from('tickets')
    .select('event_id')
    .eq('user_id', userId)
    .neq('status', 'anulado')
    .in('event_id', events.map((e) => e.event_id))
  const taken = new Set((data ?? []).map((t) => t.event_id))
  return events.map((e) => ({ ...e, taken: taken.has(e.event_id) }))
}
