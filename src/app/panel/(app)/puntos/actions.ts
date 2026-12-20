'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'
import { PODIUM_TAG } from '@/lib/rewards'

export type AdjustPointsState = {
  error?: string
  message?: string
  /** Lo que se había escrito, para no perderlo cuando hay un error. */
  values?: { points: string; reason: string; note: string }
}

const UUID_RE = /^[0-9a-f-]{36}$/

/**
 * Carga un movimiento manual de puntos: un ajuste (+ o -, para corregir) o un
 * bonus (motivo "premio", siempre positivo). Los demás puntos los suma la base
 * según las reglas. RLS también exige organizador y motivo ajuste/premio.
 */
export async function adjustPoints(_prev: AdjustPointsState, formData: FormData): Promise<AdjustPointsState> {
  const supabase = await requireOrganizer()
  const userId = String(formData.get('userId') ?? '')
  const seasonId = String(formData.get('seasonId') ?? '')
  const rawPoints = String(formData.get('points') ?? '')
  const points = Number(rawPoints.replace(/\s/g, ''))
  const reason = String(formData.get('reason') ?? '')
  const note = String(formData.get('note') ?? '').trim().replace(/\s+/g, ' ')
  const values = { points: rawPoints, reason, note }

  if (!UUID_RE.test(userId) || !UUID_RE.test(seasonId)) return { error: 'Faltan datos. Recargá la página.', values }
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 10000) {
    return { error: 'Poné una cantidad de puntos distinta de 0 (por ejemplo 20 o -10).', values }
  }
  if (reason !== 'ajuste' && reason !== 'premio') return { error: 'Elegí el motivo.', values }
  if (reason === 'premio' && points < 0) return { error: 'Un bonus suma puntos: para restar usá “Ajuste”.', values }
  if ([...note].length > 200) return { error: 'La nota es muy larga (máximo 200 caracteres).', values }
  if (reason === 'ajuste' && [...note].length < 3) return { error: 'Contá brevemente el motivo del ajuste (queda registrado).', values }

  const { error } = await supabase
    .from('points_ledger')
    .insert({ user_id: userId, season_id: seasonId, points, reason, note: note || null })
  if (error) return { error: 'No se pudieron cargar los puntos.', values }

  revalidatePath('/panel/puntos', 'layout')
  revalidatePath('/rewards')
  updateTag(PODIUM_TAG) // la home muestra los primeros puestos
  return { message: `Movimiento cargado: ${points > 0 ? `+${points}` : points} puntos` }
}
