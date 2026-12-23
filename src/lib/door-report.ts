import 'server-only'
import { createClient } from '@/lib/supabase/server'

export type DoorPhone = {
  key: string
  name: string
  /** Contestó hace menos de un minuto. */
  live: boolean
  lastSeenAt: string
  tickets: number
  pending: number
  entries: number
}
export type DoorClash = { key: string; holder: string | null; sector: string | null; at: string; previousAt: string | null; isVoid: boolean; isOld: boolean }
export type DoorUndone = { key: string; holder: string | null; at: string; by: string | null }
export type DoorReport = { phones: DoorPhone[]; clashes: DoorClash[]; undone: DoorUndone[] }

type RawReport = {
  devices: { device: string; name: string; last_seen_at: string; tickets: number; pending: number; entries: number }[]
  duplicates: { holder: string | null; sector: string | null; at: string; previous_at: string | null; void: boolean; old: boolean }[]
  undone: { holder: string | null; at: string; by: string | null }[]
}

const LIVE_MS = 60_000

/** Celulares que abrieron la puerta de una fecha y QR que entraron dos veces. Null si no se pudo leer. */
export async function getDoorReport(eventId: string): Promise<DoorReport | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('door_report', { _event_id: eventId })
  if (error || !data) return null
  const raw = data as RawReport
  const now = Date.now()
  // Varios celulares pueden usar la misma cuenta: se numeran.
  const total = new Map<string, number>()
  for (const d of raw.devices) total.set(d.name, (total.get(d.name) ?? 0) + 1)
  const seen = new Map<string, number>()
  return {
    undone: raw.undone.map((u, i) => ({ key: `${u.at}-${i}`, holder: u.holder, at: u.at, by: u.by })),
    phones: raw.devices.map((d) => {
      const n = (seen.get(d.name) ?? 0) + 1
      seen.set(d.name, n)
      return {
        key: d.device,
        name: (total.get(d.name) ?? 0) > 1 ? `${d.name} (celular ${n})` : d.name,
        live: now - Date.parse(d.last_seen_at) < LIVE_MS,
        lastSeenAt: d.last_seen_at,
        tickets: d.tickets,
        pending: d.pending,
        entries: d.entries,
      }
    }),
    clashes: raw.duplicates.map((c, i) => ({ key: `${c.at}-${i}`, holder: c.holder, sector: c.sector, at: c.at, previousAt: c.previous_at, isVoid: c.void, isOld: c.old })),
  }
}
