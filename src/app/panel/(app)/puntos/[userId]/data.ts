import 'server-only'
import { toLocalInputs } from '@/lib/format'
import type { PointsReason } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/server'

/** Tope de movimientos en pantalla (los más recientes). */
export const MOVEMENTS_LIMIT = 200

type Season = { id: string; is_current: boolean; starts_on: string; ends_on: string }
type LedgerRow = { points: number; reason: PointsReason; season_id: string }

export type PersonTotals = {
  /** Para canjear: todas las temporadas, con los canjes ya descontados. */
  balance: number
  /** Ganados en la temporada: los que cuentan para el ranking. */
  seasonPoints: number
  attendances: number
}

const isRedemption = (reason: PointsReason) => reason === 'canje' || reason === 'canje_devolucion'

/**
 * Todos los movimientos de la persona. La API devuelve una cantidad limitada de filas por
 * pedido y un RRPP suma una por invitado: si falta algo, se pide el resto de a páginas.
 */
async function getLedger(userId: string): Promise<LedgerRow[] | null> {
  const supabase = await createClient()
  const page = (from: number, to: number) =>
    supabase.from('points_ledger').select('points, reason, season_id', { count: 'exact' }).eq('user_id', userId).order('id').range(from, to)

  const first = await page(0, 999)
  if (first.error) return null
  const size = first.data.length
  const total = first.count ?? size
  if (size === 0 || size >= total) return first.data

  const starts = Array.from({ length: Math.ceil(total / size) - 1 }, (_, i) => (i + 1) * size)
  const rest = await Promise.all(starts.map((from) => page(from, from + size - 1)))
  // Con una página menos el saldo estaría mal: mejor no mostrarlo.
  if (rest.some((r) => r.error)) return null
  return [...first.data, ...rest.flatMap((r) => r.data ?? [])]
}

/** Temporada de una fecha, igual que event_season en la base. */
function eventSeason(event: { season_id: string | null; starts_at: string }, seasons: Season[]) {
  const { date } = toLocalInputs(event.starts_at)
  return event.season_id ?? seasons.find((s) => s.starts_on <= date && date <= s.ends_on)?.id ?? seasons.find((s) => s.is_current)?.id
}

/** Saldo, puntos de la temporada y asistencias; null si algo no se pudo leer. `seasons`: de la más nueva a la más vieja. */
export async function getPersonTotals(userId: string, season: Season, seasons: Season[]): Promise<PersonTotals | null> {
  const supabase = await createClient()
  const [ledger, { data: attendances }] = await Promise.all([
    getLedger(userId),
    // De la puerta y no de los movimientos: con la regla en 0, una asistencia no deja movimiento.
    // Haber entrado a la fecha de prueba no es una asistencia.
    supabase.from('attendances').select('events!inner(season_id, starts_at)').eq('events.is_test', false).eq('user_id', userId),
  ])
  if (!ledger || !attendances) return null

  const sum = (rows: LedgerRow[]) => rows.reduce((total, r) => total + r.points, 0)
  return {
    balance: sum(ledger),
    seasonPoints: sum(ledger.filter((r) => r.season_id === season.id && !isRedemption(r.reason))),
    attendances: attendances.filter((a) => a.events && eventSeason(a.events, seasons) === season.id).length,
  }
}

/** Movimientos de la temporada, más recientes primero. */
export async function getMovements(userId: string, seasonId: string) {
  const supabase = await createClient()
  const { data, error, count } = await supabase
    .from('points_ledger')
    .select('id, points, reason, note, created_at, events(name), creator:profiles!points_ledger_created_by_fkey(full_name)', { count: 'exact' })
    .eq('user_id', userId)
    .eq('season_id', seasonId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(MOVEMENTS_LIMIT)
  return { movements: data ?? [], total: count ?? data?.length ?? 0, error: error?.message ?? null }
}
