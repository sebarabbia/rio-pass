import 'server-only'
import { cacheLife, cacheTag } from 'next/cache'
import { connection } from 'next/server'
import { createPublicClient } from '@/lib/supabase/public'
import { createClient } from '@/lib/supabase/server'
import type { CatalogReward, Discount, EntryEvent, MyRewards, PointsRules, RankingRow } from '@/lib/rewards-shared'

// RIO REWARDS: puntos, premios y ranking (único, sin ligas). Ver la migración rio_rewards.

/** Tag del ranking cacheado (home y /rewards): se invalida al cambiar la temporada o ajustar puntos. */
export const PODIUM_TAG = 'rewards-podium'
/** Tag de las reglas de puntos: lo invalida el panel al guardarlas. */
export const RULES_TAG = 'points-rules'

const RULE_COLUMNS =
  'registro, compra, asistencia, racha_2, racha_3, racha_4, racha_5, asistencia_perfecta, qr_extra, invitado_rrpp'

/** Cliente con la sesión de quien mira: valida el vencimiento contra la hora, así que espera al pedido. */
async function sessionClient() {
  await connection()
  return createClient()
}

/** Reglas vigentes (públicas, cacheadas hasta que se editan en el panel). */
export async function getPointsRules(): Promise<PointsRules> {
  'use cache'
  cacheTag(RULES_TAG)
  cacheLife('hours')
  const { data, error } = await createPublicClient().from('points_rules').select(RULE_COLUMNS).single()
  if (error) throw new Error(`No se pudieron cargar las reglas de puntos: ${error.message}`)
  return data
}

/** Catálogo con la disponibilidad de este momento (horarios, cupo y stock): nunca se cachea. */
export async function getCatalog(): Promise<CatalogReward[]> {
  const supabase = await sessionClient()
  const { data, error } = await supabase.rpc('rewards_catalog')
  if (error) throw new Error(`No se pudo cargar el catálogo: ${error.message}`)
  return data
}

/** Fechas para las que se puede canjear una entrada libre ahora mismo. */
export async function getEntryEvents(): Promise<EntryEvent[]> {
  const supabase = await sessionClient()
  const { data, error } = await supabase.rpc('reward_entry_events')
  if (error) throw new Error(`No se pudieron cargar las fechas: ${error.message}`)
  return data
}

/**
 * Ranking de la temporada actual: público y cacheado un rato, igual para todos. La fila de quien
 * mira la marca la página (is_me viene siempre en false).
 */
export async function getRanking(): Promise<RankingRow[]> {
  'use cache'
  cacheTag(PODIUM_TAG)
  cacheLife('minutes')
  const { data, error } = await createPublicClient().rpc('rewards_ranking', { _limit: 50 })
  if (error) throw new Error(`No se pudo cargar el ranking: ${error.message}`)
  return data
}

/** Saldo, puesto y puntos de la persona logueada. */
export async function getMyRewards(): Promise<MyRewards | null> {
  const supabase = await sessionClient()
  const { data, error } = await supabase.rpc('my_rewards')
  if (error) throw new Error(`No se pudieron cargar tus puntos: ${error.message}`)
  return (data as MyRewards | null) ?? null
}

/** Descuentos canjeados que la persona puede usar en esta fecha. */
export async function getMyDiscounts(eventId: string): Promise<Discount[]> {
  const supabase = await sessionClient()
  const { data } = await supabase.rpc('my_discounts', { _event_id: eventId })
  return data ?? []
}

/** Primeros puestos para la home: público y cacheado un rato (no depende de quién mira). */
export async function getPublicPodium(): Promise<{ season: string | null; rows: RankingRow[] }> {
  'use cache'
  cacheTag(PODIUM_TAG)
  cacheLife('minutes')
  const supabase = createPublicClient()
  const [{ data: season }, { data: rows }] = await Promise.all([
    supabase.from('seasons').select('name').eq('is_current', true).maybeSingle(),
    supabase.rpc('rewards_ranking', { _limit: 3 }),
  ])
  return { season: season?.name ?? null, rows: rows ?? [] }
}

/** Un canje por el código de su QR (página pública /canje/<code>). */
export async function getRedemptionByCode(code: string) {
  const { data } = await createPublicClient().rpc('get_redemption_by_code', { _code: code })
  return data?.[0] ?? null
}
