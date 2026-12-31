import 'server-only'
import { createClient } from '@/lib/supabase/server'

// Números de una fecha para el Resumen del panel: todo sale de event_dashboard()
// (una sola consulta, solo organizadores). Ver la migración rio_rewards.

/**
 * De dónde salió cada QR (sin contar los anulados):
 * compra = compra online · organizador = cortesía del panel · rrpp = invitado de un RRPP ·
 * pase = el QR propio del RRPP (no es un invitado) · premio = entrada libre canjeada con puntos.
 */
export type Origin = 'compra' | 'organizador' | 'rrpp' | 'pase' | 'premio'
export type OriginCounts = Record<Origin, number>

export type DashboardSector = OriginCounts & {
  ticket_type_id: string
  name: string
  /** Cupo de venta online del sector (null = sin tope). */
  quantity: number | null
  active: boolean
  used: number
}

/** QR emitidos por día (hora argentina). Los pases de RRPP no van acá. */
export type DashboardDay = { day: string; compra: number; organizador: number; rrpp: number; premio: number }

export type EventDashboard = {
  capacity: number | null
  /** Tope de QR sin cargo de la fecha: lo comparten RRPP (invitados y pases) y entradas canjeadas (ver freeQrUsed). */
  rrpp_total_cap: number | null
  starts_at: string
  ends_at: string | null
  /** issued = todos menos los anulados. */
  tickets: { issued: number; valid: number; used: number; void: number }
  by_origin: OriginCounts
  by_sector: DashboardSector[]
  by_day: DashboardDay[]
  /** Pedidos pagados, en pesos. */
  revenue: { total: number; fee: number; orders: number }
  revenue_by_day: { day: string; amount: number }[]
  /** Lecturas en la puerta (allowed = ingresos). late = entraron pagando la multa por llegar tarde; late_total, en pesos. */
  door: { allowed: number; rejected: number; qr: number; nfc: number; late: number; late_total: number }
  /** slot: "YYYY-MM-DDTHH:MM" en hora argentina, de a media hora. */
  entries_by_slot: { slot: string; count: number }[]
  /** Hasta 8 RRPP con más invitados (sin contar su pase). */
  top_rrpp: { rrpp_id: string; full_name: string; issued: number; used: number }[]
  /** RIO REWARDS en esta fecha: canjes con puntos (premios y entradas libres) y premios entregados en la puerta. */
  rewards: { redeemed: number; delivered: number }
}

/** QR que ocupan el tope de QR sin cargo: igual que private.free_qr_left en la base. */
export function freeQrUsed(counts: OriginCounts) {
  return counts.rrpp + counts.pase + counts.premio
}

/** Resumen de una fecha (null si la fecha no existe). Solo para organizadores. */
export async function getEventDashboard(eventId: string): Promise<EventDashboard | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('event_dashboard', { _event_id: eventId })
  if (error) throw new Error(`No se pudo cargar el resumen de la fecha: ${error.message}`)
  return data ? normalize(obj(data)) : null
}

// El jsonb llega tipado como Json: se lee con cuidado (los numeric pueden venir como texto).
type Obj = Record<string, unknown>

function obj(value: unknown): Obj {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {}
}

function list(value: unknown): Obj[] {
  return Array.isArray(value) ? value.map(obj) : []
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function numOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : num(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function origins(value: Obj): OriginCounts {
  return {
    compra: num(value.compra),
    organizador: num(value.organizador),
    rrpp: num(value.rrpp),
    pase: num(value.pase),
    premio: num(value.premio),
  }
}

function normalize(raw: Obj): EventDashboard {
  const tickets = obj(raw.tickets)
  const revenue = obj(raw.revenue)
  const door = obj(raw.door)
  const rewards = obj(raw.rewards)
  return {
    capacity: numOrNull(raw.capacity),
    rrpp_total_cap: numOrNull(raw.rrpp_total_cap),
    starts_at: str(raw.starts_at),
    ends_at: str(raw.ends_at) || null,
    tickets: { issued: num(tickets.issued), valid: num(tickets.valid), used: num(tickets.used), void: num(tickets.void) },
    by_origin: origins(obj(raw.by_origin)),
    by_sector: list(raw.by_sector).map((s) => ({
      ...origins(s),
      ticket_type_id: str(s.ticket_type_id),
      name: str(s.name) || 'Sin nombre',
      quantity: numOrNull(s.quantity),
      active: s.active !== false,
      used: num(s.used),
    })),
    by_day: list(raw.by_day).map((d) => ({
      day: str(d.day),
      compra: num(d.compra),
      organizador: num(d.organizador),
      rrpp: num(d.rrpp),
      premio: num(d.premio),
    })),
    revenue: { total: num(revenue.total), fee: num(revenue.fee), orders: num(revenue.orders) },
    revenue_by_day: list(raw.revenue_by_day).map((d) => ({ day: str(d.day), amount: num(d.amount) })),
    door: { allowed: num(door.allowed), rejected: num(door.rejected), qr: num(door.qr), nfc: num(door.nfc), late: num(door.late), late_total: num(door.late_total) },
    entries_by_slot: list(raw.entries_by_slot).map((s) => ({ slot: str(s.slot), count: num(s.count) })),
    top_rrpp: list(raw.top_rrpp).map((r) => ({
      rrpp_id: str(r.rrpp_id),
      full_name: str(r.full_name) || 'Sin nombre',
      issued: num(r.issued),
      used: num(r.used),
    })),
    rewards: { redeemed: num(rewards.redeemed), delivered: num(rewards.delivered) },
  }
}
