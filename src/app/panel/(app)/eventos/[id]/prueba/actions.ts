'use server'

import { randomBytes, randomUUID } from 'node:crypto'
import { revalidatePath, updateTag } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createTestLink, type TestRole } from '@/lib/accounts'
import { EVENTS_TAG } from '@/lib/events'
import { requireOrganizer } from '@/lib/organizer'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'

// Todo lo de la fecha de prueba. La base vuelve a controlar en cada función que sea un organizador y
// que la fecha sea la de prueba.

/** 'inventado': con el formato de los nuestros, pero de nadie. */
export type TestQrKind = 'valido' | 'usado' | 'anulado' | 'inventado'
export type TestQr = { id: string; name: string | null; sector: string | null; svg: string }

const UUID_RE = /^[0-9a-f-]{36}$/
const NEXT: Record<TestRole, string> = { rrpp: '/rrpp', puerta: '/panel/puerta', cliente: '/cuenta' }
const BATCH = 12

const eventIdOf = (data: FormData) => {
  const id = String(data.get('id') ?? '')
  return UUID_RE.test(id) ? id : null
}

/** Lo que cambió se ve en todos lados: la web guarda copia de las fechas y de sus entradas. */
function changed() {
  updateTag(EVENTS_TAG)
  revalidatePath('/panel/eventos', 'layout')
}

export async function createTestEvent() {
  const supabase = await requireOrganizer()
  const { data: id, error } = await supabase.rpc('create_test_event')
  if (error || !id) return { error: 'No se pudo crear la fecha de prueba. Probá de nuevo.' }
  changed()
  redirect(`/panel/eventos/${id}/prueba`)
}

export async function resetTestEvent(data: FormData) {
  const supabase = await requireOrganizer()
  const id = eventIdOf(data)
  const { error } = id ? await supabase.rpc('reset_test_event', { _event_id: id }) : { error: true }
  if (error) return { error: 'No se pudo volver a empezar. Probá de nuevo.' }
  changed()
}

export async function deleteTestEvent(data: FormData) {
  const supabase = await requireOrganizer()
  const id = eventIdOf(data)
  const { error } = id ? await supabase.rpc('delete_test_event', { _event_id: id }) : { error: true }
  if (error) return { error: 'No se pudo borrar la prueba. Probá de nuevo.' }
  changed()
  redirect('/panel/eventos')
}

/** Hace entrar a varias personas inventadas. Devuelve cuántas entraron, o null si falló. */
export async function letIn(eventId: string, count: number): Promise<number | null> {
  const supabase = await requireOrganizer()
  const { data, error } = await supabase.rpc('test_door_burst', { _event_id: eventId, _count: count })
  return error ? null : data
}

/** Link de un solo uso para entrar como una de las cuentas de prueba, con su QR. */
export async function enterAs(role: TestRole): Promise<{ url: string; svg: string } | null> {
  const supabase = await requireOrganizer()
  if (!Object.hasOwn(NEXT, role)) return null
  try {
    const token = await createTestLink(supabase, role)
    // La puerta se abre en la misma dirección que el panel, que puede no ser la del sitio.
    const origin = role === 'puerta' ? await panelOrigin() : await getOrigin()
    const url = `${origin}/auth/confirm?${new URLSearchParams({ token_hash: token, type: 'magiclink', next: NEXT[role] })}`
    return { url, svg: await qrSvg(url) }
  } catch {
    return null
  }
}

async function panelOrigin() {
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host')
  if (!host) return getOrigin()
  const local = host.startsWith('localhost') || host.startsWith('127.0.0.1')
  return `${h.get('x-forwarded-proto') ?? (local ? 'http' : 'https')}://${host}`
}

/** Unos cuantos QR al azar de la fecha de prueba, para leer con el celular de la puerta. */
export async function testQrs(eventId: string, kind: TestQrKind): Promise<TestQr[] | null> {
  const supabase = await requireOrganizer()
  if (!UUID_RE.test(eventId)) return null
  const origin = await getOrigin()
  if (kind === 'inventado') {
    return [{ id: randomUUID(), name: null, sector: null, svg: await qrSvg(ticketUrl(origin, randomBytes(16).toString('base64url'))) }]
  }
  if (!['valido', 'usado', 'anulado'].includes(kind)) return null

  const pick = () =>
    supabase
      .from('tickets')
      .select('id, code, holder_name, ticket_types(name), events!inner(is_test)')
      .eq('event_id', eventId)
      .eq('events.is_test', true)
      .eq('status', kind)
      .order('id')
      .limit(BATCH)
  // Los identificadores son al azar: empezar por uno cualquiera es mezclar. Si justo cayó cerca del final, desde el principio.
  let { data, error } = await pick().gte('id', randomUUID())
  if (!error && data?.length === 0) ({ data, error } = await pick())
  if (error || !data) return null
  return Promise.all(data.map(async (t) => ({ id: t.id, name: t.holder_name, sector: t.ticket_types?.name ?? null, svg: await qrSvg(ticketUrl(origin, t.code)) })))
}
