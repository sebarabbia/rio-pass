import 'server-only'
import type { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/database.types'

type Supabase = Awaited<ReturnType<typeof createClient>>
type BoardRow = Database['public']['Functions']['event_rrpp_board']['Returns'][number]

const PAGE = 1000 // la base devuelve hasta 1000 filas por pedido

/** Los QR sin cargo que se mandaron para la fecha: cortesías, y los de los RRPP (el suyo y los de invitar). */
export async function getSentTickets(supabase: Supabase, eventId: string) {
  const load = (from: number) =>
    supabase
      .from('tickets')
      .select(
        'id, code, holder_name, holder_email, holder_phone, status, kind, user_id, rrpp_id, created_at, ticket_types(name), issuer:profiles!tickets_issued_by_fkey(id, full_name), rrpp:profiles!tickets_rrpp_id_fkey(full_name, email, phone)',
      )
      .eq('event_id', eventId)
      .in('kind', ['invitacion', 'rrpp'])
      .neq('status', 'anulado')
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

type Ticket = Awaited<ReturnType<typeof getSentTickets>>['tickets'][number]

/** cortesia = del panel · suyo = para que entre el RRPP · libre = del RRPP, sin transferir · invitado = ya lo transfirió. */
export type Qr = {
  id: string
  code: string
  type: 'cortesia' | 'suyo' | 'libre' | 'invitado'
  name: string
  email: string | null
  sector: string | null
  used: boolean
}

export type Person = {
  key: string
  name: string
  email: string | null
  phone: string | null
  /** Solo si es RRPP. `active`: sigue siendo RRPP, se le pueden entregar QR. */
  rrpp: { id: string; active: boolean; enabled: boolean; quota: number; issued: number; passed: number; managerId: string | null; manager: string | null } | null
  /** Quiénes le mandaron cortesías. */
  issuers: { id: string; name: string }[]
  qrs: Qr[]
  used: number
  /** Último envío. */
  last: string
}

function toQr(t: Ticket): Qr {
  return {
    id: t.id,
    code: t.code,
    type: t.kind === 'rrpp' ? 'suyo' : !t.rrpp_id ? 'cortesia' : t.user_id === t.rrpp_id ? 'libre' : 'invitado',
    name: t.holder_name || 'Invitado',
    email: t.holder_email,
    sector: t.ticket_types?.name ?? null,
    used: t.status === 'usado',
  }
}

/** Una fila por persona: todos los RRPP (tengan QR o no) y todos los que recibieron cortesías. */
export function groupPeople(tickets: Ticket[], board: BoardRow[], baseQuota: number): Person[] {
  const people = new Map<string, Person>()
  const rrppByEmail = new Map<string, string>()

  for (const r of board) {
    people.set(r.rrpp_id, {
      key: r.rrpp_id,
      name: r.full_name || 'Sin nombre',
      email: r.email,
      phone: r.phone,
      rrpp: { id: r.rrpp_id, active: true, enabled: r.enabled, quota: baseQuota + r.extra, issued: 0, passed: 0, managerId: r.manager_id, manager: r.manager_name },
      issuers: [],
      qrs: [],
      used: 0,
      last: '',
    })
    if (r.email) rrppByEmail.set(r.email.toLowerCase(), r.rrpp_id)
  }

  for (const t of tickets) {
    const email = t.holder_email?.toLowerCase()
    // Una cortesía mandada a un RRPP va en la fila de ese RRPP.
    const key = t.rrpp_id ?? (t.user_id && people.get(t.user_id)?.rrpp ? t.user_id : ((email && rrppByEmail.get(email)) ?? email ?? t.id))
    let person = people.get(key)
    if (!person) {
      person = {
        key,
        name: (t.rrpp_id ? t.rrpp?.full_name : t.holder_name) || 'Sin nombre',
        email: t.rrpp_id ? (t.rrpp?.email ?? null) : t.holder_email,
        phone: t.rrpp_id ? (t.rrpp?.phone ?? null) : t.holder_phone,
        // Dejó de ser RRPP, pero sus QR siguen valiendo.
        rrpp: t.rrpp_id ? { id: t.rrpp_id, active: false, enabled: false, quota: 0, issued: 0, passed: 0, managerId: null, manager: null } : null,
        issuers: [],
        qrs: [],
        used: 0,
        last: '',
      }
      people.set(key, person)
    }
    const qr = toQr(t)
    person.qrs.push(qr)
    if (qr.used) person.used++
    if (t.created_at > person.last) person.last = t.created_at
    if (t.rrpp_id) {
      person.rrpp!.issued++
      if (qr.type === 'invitado') person.rrpp!.passed++
    } else {
      person.phone ??= t.holder_phone
      const issuer = t.issuer
      if (issuer && !person.issuers.some((i) => i.id === issuer.id)) person.issuers.push({ id: issuer.id, name: issuer.full_name || 'Sin nombre' })
    }
  }

  const order = { suyo: 0, invitado: 1, libre: 2, cortesia: 3 }
  for (const p of people.values()) p.qrs.sort((a, b) => order[a.type] - order[b.type])
  return [...people.values()]
}
