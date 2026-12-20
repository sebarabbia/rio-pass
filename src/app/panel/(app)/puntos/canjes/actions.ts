'use server'

import { revalidatePath } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'
import { rewardErrorMessage } from '@/lib/rewards-shared'

const UUID_RE = /^[0-9a-f-]{36}$/

/** Cancela un canje. La base decide si se puede, devuelve los puntos y el stock, y anula el QR. */
export async function cancelRedemption(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Faltan datos. Recargá la página.' }

  const { error } = await supabase.rpc('cancel_redemption', { _redemption_id: id })

  // También si falló: lo más probable es que la lista en pantalla haya quedado vieja.
  revalidatePath('/panel/puntos', 'layout')
  revalidatePath('/panel/eventos', 'layout') // una entrada canjeada ocupa cupo y se ve en Vendidas
  revalidatePath('/rewards')
  revalidatePath('/cuenta')

  if (error) {
    const message = rewardErrorMessage(error.message)
    // El texto para un error desconocido habla de canjear, no de cancelar.
    return { error: message === rewardErrorMessage(undefined) ? 'No se pudo cancelar el canje. Probá de nuevo.' : message }
  }
  return {}
}
