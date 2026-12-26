import 'server-only'
import type { RedemptionStatus } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/server'
import type { Redemption } from './RedemptionsTable'

/** Tope de canjes por lista (los más recientes). */
export const REDEMPTIONS_LIMIT = 200

// Hay tres relaciones con profiles: cada una se pide por el nombre de su clave.
const COLUMNS =
  'id, user_id, kind, name, points, status, parent_id, created_at, delivered_at, used_at, cancelled_at, events(name), tickets(status), person:profiles!reward_redemptions_user_id_fkey!inner(full_name, email), deliverer:profiles!reward_redemptions_delivered_by_fkey(full_name), canceller:profiles!reward_redemptions_cancelled_by_fkey(full_name)'

type Result = { rows: Redemption[]; total: number; error: string | null }

/** Canjes más recientes primero, de todos o de una persona. RLS: solo el organizador ve los ajenos. */
export async function getRedemptions({ userId, status }: { userId?: string; status?: RedemptionStatus }): Promise<Result> {
  const supabase = await createClient()
  let query = supabase
    .from('reward_redemptions')
    .select(COLUMNS, { count: 'exact' })
    .order('created_at', { ascending: false })
    // La caja y su premio se crean en el mismo instante: primero la caja.
    .order('parent_id', { ascending: true, nullsFirst: true })
    .limit(REDEMPTIONS_LIMIT)
  // En la lista de todos no van los de la fecha de prueba.
  query = userId ? query.eq('user_id', userId) : query.eq('person.is_test', false)
  if (status) query = query.eq('status', status)
  const { data, error, count } = await query
  if (error) return { rows: [], total: 0, error: error.message }

  // Qué tocó en cada caja. Va aparte porque con un filtro el premio puede no estar en la lista;
  // y de a 100, para que la dirección del pedido no se haga demasiado larga.
  const boxIds = data.filter((r) => r.kind === 'caja').map((r) => r.id)
  const chunks = Array.from({ length: Math.ceil(boxIds.length / 100) }, (_, i) => boxIds.slice(i * 100, (i + 1) * 100))
  const answers = await Promise.all(
    chunks.map((ids) => supabase.from('reward_redemptions').select('parent_id, name, status').in('parent_id', ids)),
  )
  const failed = answers.find((a) => a.error)
  if (failed?.error) return { rows: [], total: 0, error: failed.error.message }
  const prizes = new Map(answers.flatMap((a) => a.data ?? []).map((p) => [p.parent_id, { name: p.name, status: p.status }]))

  return { rows: data.map((r) => ({ ...r, prize: prizes.get(r.id) ?? null })), total: count ?? data.length, error: null }
}
