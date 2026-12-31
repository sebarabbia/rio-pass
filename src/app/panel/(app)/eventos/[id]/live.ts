// Lo que devuelve event_live_numbers(): los números de la puerta en este momento.
type Pair = { total: number; used: number }
export type LiveEntry = { id: number; at: string; name: string; sector: string | null }
export type Live = {
  /** Hora de la base al contestar. */
  now: string
  /** La fecha está en curso (desde una hora antes hasta una hora después). */
  live: boolean
  inside: number
  last_10: number
  rejected: number
  paid: Pair
  free: Pair
  /** Los pases de los RRPP. */
  rrpp: Pair
  prizes: number
  /** Los que entraron pagando la multa por llegar tarde. */
  late?: { count: number; total: number }
  last: LiveEntry[]
}

export const LIVE_FN = 'event_live_numbers'
