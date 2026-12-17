'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { PODIUM_TAG } from '@/lib/ranking'
import { requireOrganizer } from '@/lib/organizer'

/** Al crear: el id y el nombre de la temporada nueva (para ir a verla), o el error. */
export type SeasonFormState = { error?: string; warning?: string; id?: string; name?: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const UUID_RE = /^[0-9a-f-]{36}$/

/** Largo como lo cuenta Postgres (char_length). */
const chars = (text: string) => [...text].length

// La temporada actual define qué ranking muestra la web y dónde caen las fechas nuevas.
function revalidateSeasons() {
  revalidatePath('/panel/eventos', 'layout')
  revalidatePath('/panel/puntos', 'layout')
  revalidatePath('/ranking')
  updateTag(PODIUM_TAG) // la home muestra el podio de la temporada actual
}

export async function createSeason(formData: FormData): Promise<SeasonFormState> {
  const supabase = await requireOrganizer()
  const name = String(formData.get('name') ?? '').trim().replace(/\s+/g, ' ')
  const startsOn = String(formData.get('startsOn') ?? '')
  const endsOn = String(formData.get('endsOn') ?? '')
  const current = formData.get('current') === 'on'

  if (chars(name) < 2 || chars(name) > 60) return { error: 'Poné un nombre de 2 a 60 caracteres, por ejemplo "2028".' }
  if (!DATE_RE.test(startsOn) || !DATE_RE.test(endsOn)) return { error: 'Completá cuándo empieza y cuándo termina.' }
  if (endsOn < startsOn) return { error: 'El fin tiene que ser posterior al inicio.' }

  const { data, error } = await supabase.from('seasons').insert({ name, starts_on: startsOn, ends_on: endsOn }).select('id').single()
  if (error) return { error: error.code === '23505' ? 'Ya existe una temporada con ese nombre.' : 'No se pudo crear la temporada. Probá de nuevo.' }

  let warning: string | undefined
  if (current) {
    // Desmarca la anterior y marca esta en un solo paso.
    const { error: currentError } = await supabase.rpc('set_current_season', { _season_id: data.id })
    if (currentError) warning = 'La temporada se creó, pero no se pudo marcar como actual.'
  }

  revalidateSeasons()
  return { id: data.id, name, warning }
}

export async function setCurrentSeason(formData: FormData) {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Temporada inválida.' }

  const { error } = await supabase.rpc('set_current_season', { _season_id: id })
  if (error) return { error: 'No se pudo cambiar la temporada actual. Probá de nuevo.' }
  revalidateSeasons()
}
