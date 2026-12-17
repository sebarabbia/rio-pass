'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'
import { formatPrizePositions, PRIZES_TAG } from '@/lib/ranking'

export type PrizeFormState = {
  ok?: boolean
  error?: string
  /** Lo que se había escrito, para no perderlo cuando hay un error. */
  values?: { from: string; to: string; title: string; description: string }
}

const UUID_RE = /^[0-9a-f-]{36}$/
const MAX_POSITION = 1000

/** "12" -> 12; cualquier otra cosa (vacío, decimales, letras, fuera de rango) -> null. */
function position(raw: string) {
  if (!/^\d{1,4}$/.test(raw)) return null
  const n = Number(raw)
  return n >= 1 && n <= MAX_POSITION ? n : null
}

function done() {
  revalidatePath('/panel/puntos/premios')
  revalidatePath('/ranking')
  updateTag(PRIZES_TAG) // la web pública se actualiza al instante
}

/** Crea un premio (sin id) o edita uno (con id). Un premio cubre un puesto o un rango de puestos. */
export async function savePrize(_prev: PrizeFormState, formData: FormData): Promise<PrizeFormState> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const rawFrom = String(formData.get('from') ?? '').trim()
  const rawTo = String(formData.get('to') ?? '').trim()
  const title = String(formData.get('title') ?? '').trim().replace(/\s+/g, ' ')
  // La descripción puede tener renglones (se muestran tal cual); como mucho uno en blanco seguido.
  const description = String(formData.get('description') ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const values = { from: rawFrom, to: rawTo, title, description }

  const from = position(rawFrom)
  // "Hasta" vacío: es un solo puesto.
  const to = rawTo === '' ? from : position(rawTo)
  if (from === null) return { error: `El puesto “desde” tiene que ser un número entero del 1 al ${MAX_POSITION}.`, values }
  if (to === null) return { error: `El puesto “hasta” tiene que ser un número entero del 1 al ${MAX_POSITION}.`, values }
  if (to < from) return { error: 'El puesto “hasta” no puede ser menor que el “desde”.', values }
  const titleLength = [...title].length
  if (titleLength < 2 || titleLength > 80) return { error: 'El título tiene que tener entre 2 y 80 caracteres.', values }
  if ([...description].length > 300) return { error: 'La descripción es muy larga (máximo 300 caracteres).', values }

  // Temporada y liga: al crear vienen del formulario; al editar, del premio guardado.
  let seasonId: string
  let league: string
  if (id) {
    if (!UUID_RE.test(id)) return { error: 'Faltan datos. Recargá la página.', values }
    const { data: current } = await supabase.from('season_prizes').select('season_id, league').eq('id', id).maybeSingle()
    if (!current) return { error: 'Ese premio ya no existe. Recargá la página.', values }
    seasonId = current.season_id
    league = current.league
  } else {
    seasonId = String(formData.get('seasonId') ?? '')
    league = String(formData.get('league') ?? '')
    if (!UUID_RE.test(seasonId) || (league !== 'clientes' && league !== 'rrpp')) {
      return { error: 'Faltan datos. Recargá la página.', values }
    }
  }

  // Dos premios no pueden cubrir el mismo puesto en la misma temporada y liga.
  const { data: others, error: readError } = await supabase
    .from('season_prizes')
    .select('id, title, position_from, position_to')
    .eq('season_id', seasonId)
    .eq('league', league)
  if (readError) return { error: 'No se pudo guardar el premio.', values }
  const clash = (others ?? []).find((p) => p.id !== id && p.position_from <= to && from <= p.position_to)
  if (clash) {
    const where = formatPrizePositions(clash.position_from, clash.position_to)
    return { error: `Se superpone con “${clash.title}” (${where.charAt(0).toLowerCase()}${where.slice(1)}).`, values }
  }

  const row = { position_from: from, position_to: to, title, description }
  const { error } = id
    ? await supabase.from('season_prizes').update(row).eq('id', id)
    : await supabase.from('season_prizes').insert({ ...row, season_id: seasonId, league })
  if (error) {
    return { error: error.code === '23503' ? 'Esa temporada ya no existe. Recargá la página.' : 'No se pudo guardar el premio.', values }
  }

  done()
  return { ok: true }
}

export async function deletePrize(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Faltan datos. Recargá la página.' }
  const { error } = await supabase.from('season_prizes').delete().eq('id', id)
  if (error) return { error: 'No se pudo eliminar el premio.' }
  done()
  return {}
}
