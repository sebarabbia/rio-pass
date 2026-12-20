'use server'

import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth'
import { rewardErrorMessage, type RedeemResult } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f-]{36}$/
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value)

export type RedeemResponse = { ok: true; result: RedeemResult } | { ok: false; error: string; needsLogin?: boolean }

/** Canjea puntos por un premio. Saldo, stock, horario y cupo los decide la base, en una sola operación. */
export async function redeemReward(rewardId: string, eventId: string | null = null): Promise<RedeemResponse> {
  if (!(await getCurrentUser())) return { ok: false, needsLogin: true, error: rewardErrorMessage('sin_sesion') }
  if (!isUuid(rewardId)) return { ok: false, error: rewardErrorMessage('premio_no_disponible') }
  if (eventId !== null && !isUuid(eventId)) return { ok: false, error: rewardErrorMessage('elegi_fecha') }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('redeem_reward', {
    _reward_id: rewardId,
    ...(eventId ? { _event_id: eventId } : {}),
  })
  // También si falló: lo más probable es que el catálogo en pantalla haya quedado viejo.
  refreshRewards()
  if (error) return { ok: false, error: rewardErrorMessage(error.message) }
  return { ok: true, result: data as RedeemResult }
}

export type ClaimResponse = { ok: true; ticketCode: string } | { ok: false; error: string }

/** Elige la fecha de una entrada libre que salió en la caja sorpresa y emite su QR. */
export async function claimRewardEntry(redemptionId: string, eventId: string): Promise<ClaimResponse> {
  if (!(await getCurrentUser())) return { ok: false, error: rewardErrorMessage('sin_sesion') }
  if (!isUuid(redemptionId)) return { ok: false, error: rewardErrorMessage('canje_no_disponible') }
  if (!isUuid(eventId)) return { ok: false, error: rewardErrorMessage('elegi_fecha') }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('claim_reward_entry', { _redemption_id: redemptionId, _event_id: eventId })
  refreshRewards()
  if (error) return { ok: false, error: rewardErrorMessage(error.message) }
  return { ok: true, ticketCode: (data as { ticket_code: string }).ticket_code }
}

function refreshRewards() {
  revalidatePath('/rewards')
  revalidatePath('/cuenta')
}
