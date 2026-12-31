import 'server-only'
import { cache } from 'react'
import { upcomingSince } from '@/lib/events'
import { createPublicClient } from '@/lib/supabase/public'
import type { createClient } from '@/lib/supabase/server'

// El QR de temporada del RRPP: uno solo, el mismo en todas las fechas (tabla rrpp_passes). La base lo
// habilita sola cuando la persona se hace RRPP; por fecha entra una vez.

type Supabase = Awaited<ReturnType<typeof createClient>>

export type PassDate = { id: string; name: string; starts_at: string; status: 'valido' | 'usado'; used_at: string | null }
export type RrppPass = { code: string; name: string; season: string | null; active: boolean; dates: PassDate[] }

const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/

/** El QR de temporada de ese código (o del QR de una de sus fechas). null: no es de un RRPP. */
export const getRrppPass = cache(async (code: string): Promise<RrppPass | null> => {
  if (!CODE_RE.test(code)) return null
  const { data, error } = await createPublicClient().rpc('get_rrpp_pass', { _code: code })
  // La base no contestó: no es lo mismo que un QR que no existe (en el celular se abre la copia guardada).
  if (error) throw new Error('No se pudo leer el QR')
  const pass = data[0]
  return pass
    ? { code: pass.code, name: pass.holder_name || 'RRPP', season: pass.season_name, active: pass.active, dates: (pass.dates ?? []) as PassDate[] }
    : null
})

/** El QR de temporada de quien está logueado: el de la próxima fecha. null si todavía no hay fechas. */
export async function getMyRrppPass(supabase: Supabase): Promise<RrppPass | null> {
  const { data } = await supabase.rpc('rrpp_event_status')
  const code = data?.find((s) => s.pass_code)?.pass_code
  return code ? getRrppPass(code) : null
}

/** Los QR que le quedan para invitar en la fecha más próxima que tenga alguno. */
export async function getNextSpares(supabase: Supabase, userId: string) {
  const { data } = await supabase
    .from('tickets')
    .select('id, code, event_id, events!inner(name, starts_at, status)')
    .eq('rrpp_id', userId)
    .eq('user_id', userId)
    .eq('kind', 'invitacion')
    .eq('status', 'valido')
    .eq('events.status', 'publicado')
    .gte('events.starts_at', upcomingSince())
    .order('created_at')
    .order('id')
  const next = data?.toSorted((a, b) => a.events.starts_at.localeCompare(b.events.starts_at))[0]
  return next ? { eventId: next.event_id, event: next.events, spares: data!.filter((t) => t.event_id === next.event_id).map(({ id, code }) => ({ id, code })) } : null
}
