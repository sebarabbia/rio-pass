'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'
import { RULES_TAG } from '@/lib/rewards'
import type { PointsRuleKey } from '@/lib/rewards-shared'
import { parseRules, readRules, type RuleValues } from './rules'

export type SaveRulesState = {
  error?: string
  /** La regla que hay que corregir. */
  field?: PointsRuleKey
  message?: string
  values?: RuleValues
}

/** Guarda cuántos puntos suma cada acción. Los movimientos ya cargados no cambian. */
export async function saveRules(_prev: SaveRulesState, formData: FormData): Promise<SaveRulesState> {
  const supabase = await requireOrganizer()
  const values = readRules(formData)
  const parsed = parseRules(values)
  if (parsed.error !== undefined) return { error: parsed.error, field: parsed.field, values }

  // Hay una sola fila. Si RLS no deja editarla no da error: vuelve vacío.
  const { data, error } = await supabase.from('points_rules').update(parsed.rules).eq('id', true).select('id').maybeSingle()
  if (error || !data) return { error: 'No se pudieron guardar las reglas. Probá de nuevo.', values }

  updateTag(RULES_TAG) // la web muestra los puntos de cada acción
  revalidatePath('/panel/puntos/reglas')
  revalidatePath('/rewards')
  return { message: 'Reglas guardadas', values }
}
