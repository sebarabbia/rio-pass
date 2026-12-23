// RIO REWARDS: tipos, textos y reglas que usan tanto el navegador como el servidor.
// Las consultas a la base están en src/lib/rewards.ts (solo servidor).
import type { Database, Tables } from '@/lib/database.types'
import { SUPABASE_URL } from '@/lib/supabase/config'

export type RewardKind = Database['public']['Enums']['reward_kind']
export type RedemptionStatus = Database['public']['Enums']['redemption_status']
export type PointsReason = Database['public']['Enums']['points_reason']
export type TicketKind = Database['public']['Enums']['ticket_kind']

/** Un premio del catálogo con su disponibilidad en este momento (rewards_catalog). */
export type CatalogReward = Database['public']['Functions']['rewards_catalog']['Returns'][number]
/** Una fila del ranking único (rewards_ranking): nombre completo, sin ligas. */
export type RankingRow = Database['public']['Functions']['rewards_ranking']['Returns'][number]
/** Fecha para la que se puede canjear una entrada libre (reward_entry_events). */
export type EntryEvent = Database['public']['Functions']['reward_entry_events']['Returns'][number]
/** Descuento canjeado que se puede usar en una compra (my_discounts). */
export type Discount = Database['public']['Functions']['my_discounts']['Returns'][number]

export type PointsRules = Pick<
  Tables<'points_rules'>,
  | 'registro'
  | 'compra'
  | 'asistencia'
  | 'racha_2'
  | 'racha_3'
  | 'racha_4'
  | 'racha_5'
  | 'asistencia_perfecta'
  | 'qr_extra'
  | 'invitado_rrpp'
>
export type PointsRuleKey = keyof PointsRules

/** Lo que devuelve my_rewards(): saldo y situación de la persona logueada. */
export type MyRewards = {
  /** Puntos para canjear (todo lo ganado menos lo canjeado; no vencen). */
  balance: number
  season_id: string | null
  season_name: string | null
  season_ends_on: string | null
  /** Puntos ganados en la temporada: los que cuentan para el ranking (canjear no los baja). */
  season_points: number
  attendances: number
  position: number | null
  players: number
  /** Personal de Rio (organizador, puerta, barra): no compite en el ranking. */
  staff: boolean
}

/** Lo que devuelve redeem_reward() al canjear. */
export type RedeemResult = {
  id: string
  kind: RewardKind
  name: string
  code: string
  /** Solo en "entrada": el código del QR de ingreso emitido (/qr/<code>). */
  ticket_code: string | null
  /** Solo en "caja": lo que salió. */
  prize: { id: string; kind: RewardKind; name: string; code: string } | null
  balance: number
}

/** "1 punto" / "120 puntos". */
export function formatPoints(points: number) {
  return `${points.toLocaleString('es-AR')} ${Math.abs(points) === 1 ? 'punto' : 'puntos'}`
}

/** "02:00:00" + "04:00:00" -> "2 a 4 h" (los minutos solo si hacen falta). */
export function formatWindow(start: string | null, end: string | null) {
  if (!start || !end) return null
  const short = (t: string) => {
    const [h, m] = t.split(':')
    return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`
  }
  return `${short(start)} a ${short(end)} h`
}

export const REWARD_PHOTOS_BUCKET = 'reward-photos'
export const REWARD_PHOTO_PATH_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/

export function rewardPhotoUrl(path: string | null) {
  return path ? `${SUPABASE_URL}/storage/v1/object/public/${REWARD_PHOTOS_BUCKET}/${path}` : null
}

// ---------------------------------------------------------------- Textos

/** Cómo se llama cada tipo de entrada/QR para la gente. */
export const TICKET_KIND_LABEL: Record<TicketKind, string> = {
  entrada: 'Entrada',
  invitacion: 'Invitación',
  rrpp: 'QR de RRPP',
  premio: 'Entrada canjeada',
}

export const REWARD_KIND_LABEL: Record<RewardKind, string> = {
  retiro: 'Se retira en la puerta',
  entrada: 'Entrada libre',
  descuento: 'Descuento en tu compra',
  caja: 'Caja sorpresa',
}

export const REDEMPTION_STATUS_LABEL: Record<RedemptionStatus, string> = {
  pendiente: 'Sin usar',
  entregado: 'Entregado',
  usado: 'Usado',
  cancelado: 'Cancelado',
}

/** Nombre de cada movimiento de puntos (cuenta y panel). */
export const REASON_LABELS: Record<PointsReason, string> = {
  registro: 'Creaste tu cuenta',
  compra: 'Entrada anticipada',
  asistencia: 'Asistencia',
  racha: 'Fechas seguidas',
  asistencia_perfecta: 'Asistencia perfecta',
  qr_extra: 'QR compartido',
  invitado_rrpp: 'Entró tu invitado',
  premio: 'Bonus',
  ajuste: 'Ajuste',
  devolucion: 'Entrada anulada',
  canje: 'Canje',
  canje_devolucion: 'Canje devuelto',
}

/** Entrada libre sin fecha para elegir: ya tiene QR para todas, no hay lugar, o las que quedan son secretas. */
export const NO_ENTRY_DATES = 'Por ahora no hay una fecha para elegir. Te la guardamos para la próxima.'

/** Por qué un premio no se puede canjear en este momento. */
export function unavailableText(reward: Pick<CatalogReward, 'unavailable_reason' | 'window_start' | 'window_end'>) {
  const window = formatWindow(reward.window_start, reward.window_end)
  switch (reward.unavailable_reason) {
    case 'sin_stock':
      return 'Agotado por ahora.'
    case 'sin_fechas':
      return 'Ahora no hay fechas con cupo. Cuando se habilite una, la vas a poder canjear.'
    case 'fuera_de_horario':
      return window ? `Se puede canjear de ${window}, en las noches de Rio.` : 'Se puede canjear en las noches de Rio.'
    default:
      return 'No está disponible por ahora.'
  }
}

/** Errores de redeem_reward / claim_reward_entry / cancel_redemption. */
const REWARD_ERRORS: Record<string, string> = {
  sin_sesion: 'Ingresá a tu cuenta para canjear.',
  premio_no_disponible: 'Ese premio ya no está disponible.',
  sin_stock: 'Ese premio se agotó.',
  sin_temporada: 'Los canjes se habilitan cuando arranca la temporada.',
  puntos_insuficientes: 'Todavía no te alcanzan los puntos para este premio.',
  fuera_de_horario: 'Ese premio se canjea solo en las noches de Rio, en su horario.',
  elegi_fecha: 'Elegí para qué fecha querés la entrada.',
  canje_no_disponible: 'Ese canje ya se usó o no está disponible.',
  fecha_no_disponible: 'Para esa fecha no se pueden canjear entradas.',
  ya_tiene_qr: 'Ya tenés un QR para esa fecha.',
  sin_cupo: 'Se terminó el cupo de entradas sin cargo para esa fecha.',
  caja_vacia: 'La caja sorpresa se quedó sin premios por ahora.',
  sin_permiso: 'No tenés permiso para hacer esto.',
  canje_inexistente: 'No encontramos ese canje.',
  ya_cancelado: 'Ese canje ya estaba cancelado.',
  ya_entregado: 'Ese premio ya se entregó: no se puede cancelar.',
  descuento_usado: 'Ese descuento ya se usó en una compra.',
  descuento_en_uso: 'Ese descuento está aplicado en una compra sin terminar. Probá de nuevo en unos minutos.',
  entrada_usada: 'Esa entrada ya se usó en la puerta.',
  caja_ya_usada: 'El premio de esa caja ya se usó.',
}

export function rewardErrorMessage(code: string | undefined) {
  return (code && REWARD_ERRORS[code]) || 'No se pudo completar el canje. Probá de nuevo.'
}

// ---------------------------------------------------------------- Qué suma puntos

export type EarnRule = { key: PointsRuleKey; title: string; detail: string; points: number }

/**
 * Todas las acciones que suman, en el orden en que se muestran. Las que están en 0 no
 * aparecen. Los puntos de invitados solo le sirven a un RRPP: se piden con `rrpp`.
 */
export function earnRules(rules: PointsRules, { rrpp = false }: { rrpp?: boolean } = {}): EarnRule[] {
  const all: Omit<EarnRule, 'points'>[] = [
    { key: 'registro', title: 'Crear tu cuenta', detail: 'Una sola vez.' },
    { key: 'compra', title: 'Comprar anticipada', detail: 'Por cada entrada que comprás en la web.' },
    { key: 'asistencia', title: 'Venir a Rio', detail: 'Cuando escanean tu QR en la puerta.' },
    { key: 'racha_2', title: '2 fechas seguidas', detail: 'Se suma a los puntos de esa noche.' },
    { key: 'racha_3', title: '3 fechas seguidas', detail: 'Se suma a los puntos de esa noche.' },
    { key: 'racha_4', title: '4 fechas seguidas', detail: 'Se suma a los puntos de esa noche.' },
    { key: 'racha_5', title: '5 fechas seguidas o más', detail: 'Cada noche que sigue la racha.' },
    { key: 'asistencia_perfecta', title: 'Asistencia perfecta', detail: 'Si venís a todas las fechas de la temporada.' },
    { key: 'qr_extra', title: 'Entradas que compartís', detail: 'Por cada QR extra de tu cuenta que entra la misma noche.' },
    ...(rrpp
      ? [{ key: 'invitado_rrpp' as const, title: 'Invitados que entran', detail: 'Por cada QR tuyo que se escanea en la puerta.' }]
      : []),
  ]
  return all.map((r) => ({ ...r, points: rules[r.key] })).filter((r) => r.points > 0)
}

// ---------------------------------------------------------------- Caja sorpresa (solo panel)

/** Probabilidad de cada premio y valor medio de la caja, en puntos. */
export function boxOdds<T extends { points: number; caja_weight: number; is_active: boolean; stock: number | null; kind: RewardKind }>(
  rewards: T[],
) {
  const inBox = rewards.filter((r) => r.is_active && r.kind !== 'caja' && r.caja_weight > 0 && (r.stock === null || r.stock > 0))
  const total = inBox.reduce((sum, r) => sum + r.caja_weight, 0)
  const odds = inBox.map((reward) => ({ reward, chance: total ? reward.caja_weight / total : 0 }))
  return { odds, expected: odds.reduce((sum, o) => sum + o.chance * o.reward.points, 0) }
}
