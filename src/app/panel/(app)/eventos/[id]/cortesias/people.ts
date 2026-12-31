import 'server-only'
import { toLocalInputs } from '@/lib/format'
import { lateText } from '@/lib/share'
import type { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/database.types'

type Supabase = Awaited<ReturnType<typeof createClient>>
type BoardRow = Database['public']['Functions']['event_rrpp_board']['Returns'][number]

const PAGE = 1000 // la base devuelve hasta 1000 filas por pedido

/**
 * Los QR sin cargo de la fecha: cortesías y los de los RRPP (el suyo y los de invitar).
 * Sin el código: el QR es la entrada de esa persona y el panel no lo muestra.
 */
export async function getFreeTickets(supabase: Supabase, eventId: string) {
  const load = (from: number) =>
    supabase
      .from('tickets')
      .select(
        'id, holder_name, holder_email, holder_phone, status, kind, user_id, rrpp_id, created_at, ticket_types(name, valid_until, late_fee), issuer:profiles!tickets_issued_by_fkey(full_name)',
      )
      .eq('event_id', eventId)
      .in('kind', ['invitacion', 'rrpp'])
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1)

  const tickets: NonNullable<Awaited<ReturnType<typeof load>>['data']> = []
  for (;;) {
    const { data, error } = await load(tickets.length)
    if (error) return { tickets, error }
    tickets.push(...data)
    if (data.length < PAGE) return { tickets, error: null }
  }
}

type Ticket = Awaited<ReturnType<typeof getFreeTickets>>['tickets'][number]

/** suyo = para que entre el RRPP · libre = sin transferir · invitado = ya lo transfirió. */
export type RrppQr = { id: string; type: 'suyo' | 'libre' | 'invitado'; name: string; email: string | null; used: boolean }

export type Rrpp = {
  id: string
  name: string
  email: string | null
  phone: string | null
  managerId: string | null
  manager: string | null
  enabled: boolean
  quota: number
  issued: number
  passed: number
  used: number
  qrs: RrppQr[]
}

export function getRrpps(board: BoardRow[], tickets: Ticket[], baseQuota: number): Rrpp[] {
  const qrs = new Map<string, RrppQr[]>()
  const enabled = new Set(board.flatMap((r) => (r.enabled ? [r.rrpp_id] : [])))
  for (const t of tickets) {
    if (!t.rrpp_id || t.status === 'anulado') continue
    // El suyo está siempre (es el de la temporada): se cuenta recién con los que le entregan para la fecha.
    if (t.kind === 'rrpp' && !enabled.has(t.rrpp_id)) continue
    const type = t.kind === 'rrpp' ? 'suyo' : t.user_id === t.rrpp_id ? 'libre' : 'invitado'
    const list = qrs.get(t.rrpp_id) ?? []
    list.push({ id: t.id, type, name: t.holder_name || 'Invitado', email: t.holder_email, used: t.status === 'usado' })
    qrs.set(t.rrpp_id, list)
  }
  const order = { suyo: 0, invitado: 1, libre: 2 }
  return board.map((r) => ({
    id: r.rrpp_id,
    name: r.full_name || 'Sin nombre',
    email: r.email,
    phone: r.phone,
    managerId: r.manager_id,
    manager: r.manager_name,
    enabled: r.enabled,
    quota: baseQuota + r.extra,
    issued: r.issued,
    passed: r.passed,
    used: r.used,
    qrs: (qrs.get(r.rrpp_id) ?? []).sort((a, b) => order[a.type] - order[b.type]),
  }))
}

/** Un envío de cortesías: los QR que se mandaron juntos a una persona. */
export type Courtesy = {
  key: string
  name: string
  email: string | null
  phone: string | null
  isRrpp: boolean
  sector: string | null
  /** Hasta qué hora vale, para el aviso. */
  late: string | null
  issuer: string | null
  /** "29/12 14:10" */
  at: string
  /** Los que todavía se pueden anular. */
  valid: string[]
  used: number
  voided: number
}

/** Historial de cortesías, de la última a la primera. Las anuladas también quedan. */
export function getCourtesies(tickets: Ticket[], board: BoardRow[]): Courtesy[] {
  const ids = new Set(board.map((r) => r.rrpp_id))
  const emails = new Set(board.flatMap((r) => (r.email ? [r.email.toLowerCase()] : [])))
  const sends = new Map<string, Courtesy>()
  for (const t of tickets) {
    if (t.kind !== 'invitacion' || t.rrpp_id) continue
    const email = t.holder_email?.toLowerCase() ?? null
    // Los que se mandan juntos se crean en el mismo instante.
    const key = [t.created_at, email ?? t.holder_name, t.ticket_types?.name].join('|')
    let send = sends.get(key)
    if (!send) {
      const { date, time } = toLocalInputs(t.created_at)
      send = {
        key,
        name: t.holder_name || 'Sin nombre',
        email: t.holder_email,
        phone: t.holder_phone,
        isRrpp: (t.user_id !== null && ids.has(t.user_id)) || (email !== null && emails.has(email)),
        sector: t.ticket_types?.name ?? null,
        late: lateText(t.ticket_types),
        issuer: t.issuer?.full_name || null,
        at: `${date.slice(8)}/${date.slice(5, 7)} ${time}`,
        valid: [],
        used: 0,
        voided: 0,
      }
      sends.set(key, send)
    }
    if (t.status === 'valido') send.valid.push(t.id)
    else if (t.status === 'usado') send.used++
    else send.voided++
  }
  return [...sends.values()]
}
