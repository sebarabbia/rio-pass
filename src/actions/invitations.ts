'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { ensureAccount } from '@/lib/accounts'
import { getCurrentUser } from '@/lib/auth'
import { MAX_INVITATIONS } from '@/lib/share'
import { salesErrorMessage, transferTicket } from '@/lib/sales'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f-]{36}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type InvitationFormState = {
  error?: string
  created?: { count: number; holderName: string; phone: string | null; email: string; accountCreated: boolean }
  fields?: { name?: string; email?: string; phone?: string; sectorId?: string; quantity?: string }
}

// Los errores vienen como códigos desde las funciones de la base (issue_invitations, void_ticket).
const ERRORS: Record<string, string> = {
  sin_permiso: 'No tenés permiso para emitir invitaciones.',
  nombre_invalido: 'Escribí el nombre del invitado.',
  email_invalido: 'Ese email no parece válido.',
  email_requerido: 'El email es obligatorio: cada QR queda asociado a una cuenta.',
  cantidad_invalida: `Podés mandar de 1 a ${MAX_INVITATIONS} QR por vez.`,
  telefono_invalido: 'El celular solo puede tener números, espacios, + y guiones.',
  evento_inexistente: 'Esa fecha ya no existe.',
  sector_invalido: 'Elegí un ticket válido.',
  qr_inexistente: 'Ese QR ya no existe.',
  qr_no_anulable: 'Solo se pueden anular QR que no se usaron.',
}

/** En la fecha de prueba se escriben mails inventados: no se crean cuentas. */
async function isTestEvent(supabase: Awaited<ReturnType<typeof createClient>>, eventId: string) {
  const { data } = await supabase.from('events').select('is_test').eq('id', eventId).maybeSingle()
  return data?.is_test ?? false
}

function revalidateInvitationPages(eventId: string) {
  revalidatePath(`/rrpp/${eventId}`)
  revalidatePath('/rrpp')
  revalidatePath('/cuenta')
  revalidatePath('/qr/[code]', 'page')
  revalidatePath(`/panel/eventos/${eventId}`)
  revalidatePath(`/panel/eventos/${eventId}/cortesias`)
  revalidatePath(`/panel/eventos/${eventId}/vendidas`)
  revalidatePath('/panel/eventos')
}

export async function issueInvitation(_prev: InvitationFormState, formData: FormData): Promise<InvitationFormState> {
  if (!(await getCurrentUser())) redirect('/ingresar')

  const eventId = String(formData.get('eventId') ?? '')
  const name = String(formData.get('name') ?? '').trim()
  const email = String(formData.get('email') ?? '').trim()
  const phone = String(formData.get('phone') ?? '').trim()
  const sectorId = String(formData.get('sectorId') ?? '')
  const quantity = String(formData.get('quantity') ?? '1').trim()
  const count = /^\d{1,3}$/.test(quantity) ? Number(quantity) : 0
  const fields = { name, email, phone, sectorId, quantity }

  if (name.length < 2) return { error: ERRORS.nombre_invalido, fields }
  if (!email) return { error: ERRORS.email_requerido, fields }
  if (count < 1 || count > MAX_INVITATIONS) return { error: ERRORS.cantidad_invalida, fields }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('issue_invitations', {
    _event_id: eventId,
    _holder_name: name,
    _holder_email: email || undefined,
    _holder_phone: phone || undefined,
    _ticket_type_id: sectorId || undefined,
    _quantity: count,
  })
  const first = data?.[0]
  if (error || !first) return { error: ERRORS[error?.message ?? ''] ?? 'No se pudo emitir la invitación. Probá de nuevo.', fields }

  // Sin cuenta con ese email: se le crea una (el QR se le asocia solo, por el email).
  let accountCreated = false
  if (!first.user_id && first.holder_email && !(await isTestEvent(supabase, eventId))) {
    try {
      accountCreated = (await ensureAccount(supabase, { email: first.holder_email, full_name: name, phone: phone || null })).created
    } catch {
      // El QR ya está emitido y vale igual: si después se registra con ese email, se le asocia.
    }
  }

  revalidateInvitationPages(eventId)
  return {
    created: {
      count: data.length,
      holderName: first.holder_name ?? name,
      phone: first.holder_phone,
      email: first.holder_email ?? email,
      accountCreated,
    },
  }
}

export async function voidInvitation(formData: FormData): Promise<{ error?: string } | void> {
  if (!(await getCurrentUser())) redirect('/ingresar')

  const ticketId = String(formData.get('ticketId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const supabase = await createClient()
  // Si la base no lo deja (ya se usó, no es tuyo), el aviso lo dice en vez de "anulado".
  const { error } = await supabase.rpc('void_ticket', { _ticket_id: ticketId })
  if (error) return { error: ERRORS[error.message] ?? 'No se pudo anular el QR. Probá de nuevo.' }
  revalidateInvitationPages(eventId)
}

/** Anula varios QR de una cortesía (los `ticketId` del formulario). */
export async function voidInvitations(formData: FormData): Promise<{ error?: string } | void> {
  if (!(await getCurrentUser())) redirect('/ingresar')
  const ids = formData.getAll('ticketId').map(String).filter((id) => UUID_RE.test(id)).slice(0, MAX_INVITATIONS)
  if (ids.length === 0) return { error: ERRORS.qr_inexistente }
  const supabase = await createClient()
  let done = 0
  let reason: string | undefined
  for (const id of ids) {
    const { error } = await supabase.rpc('void_ticket', { _ticket_id: id })
    if (error) reason ??= ERRORS[error.message] ?? 'No se pudo anular. Probá de nuevo.'
    else done++
  }
  revalidateInvitationPages(String(formData.get('eventId') ?? ''))
  if (reason) return { error: done > 0 ? `Se anularon ${done} de ${ids.length}. ${reason}` : reason }
}

export type InviteResult = { error: string } | { name: string; code: string | null }

/** El RRPP transfiere uno de los suyos. Devuelve el código nuevo, para mandarlo por WhatsApp en el momento. */
export async function transferInvitation(eventId: string, ticketId: string, rawName: string, rawEmail: string): Promise<InviteResult> {
  if (!(await getCurrentUser())) return { error: salesErrorMessage('sin_sesion') }
  const name = String(rawName).trim().replace(/\s+/g, ' ').slice(0, 80)
  const email = String(rawEmail).trim().toLowerCase()
  if (!UUID_RE.test(ticketId)) return { error: salesErrorMessage('entrada_no_transferible') }
  if (name.length < 2) return { error: ERRORS.nombre_invalido }
  if (!EMAIL_RE.test(email)) return { error: ERRORS.email_invalido }

  const supabase = await createClient()
  const result = await transferTicket(supabase, ticketId, email, name)
  if (!result.ok) {
    // Se cortó o tardó: pudo haberse hecho igual. La lista se actualiza para que se vea.
    revalidateInvitationPages(eventId)
    return { error: result.error === 'mp_error' ? 'No pudimos confirmar si se transfirió. Fijate si ya aparece en tus invitados.' : salesErrorMessage(result.error) }
  }
  const { data } = await supabase.from('tickets').select('code').eq('id', ticketId).maybeSingle()
  revalidateInvitationPages(eventId)
  return { name, code: data?.code ?? null }
}
