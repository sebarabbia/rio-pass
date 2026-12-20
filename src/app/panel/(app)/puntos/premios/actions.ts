'use server'

import { revalidatePath } from 'next/cache'
import { requireOrganizer } from '@/lib/organizer'
import { REWARD_PHOTO_PATH_RE, REWARD_PHOTOS_BUCKET } from '@/lib/rewards-shared'
import { parseReward } from './fields'

export type SaveRewardResult = { error?: string; field?: string }

const UUID_RE = /^[0-9a-f-]{36}$/

// El catálogo no se cachea en el servidor: alcanza con refrescar las páginas que lo muestran.
function done() {
  revalidatePath('/panel/puntos/premios')
  revalidatePath('/rewards')
}

/**
 * Crea un premio (sin id) o edita uno (con id). La foto ya la subió el navegador: acá llega
 * su ruta. La anterior se borra recién después de guardar; si no se guarda, se borra la nueva.
 */
export async function saveReward(formData: FormData): Promise<SaveRewardResult> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const newPhoto = String(formData.get('photoPath') ?? '') || null
  if (newPhoto && !REWARD_PHOTO_PATH_RE.test(newPhoto)) return { error: 'La foto no se subió bien. Probá de nuevo.' }

  const photos = supabase.storage.from(REWARD_PHOTOS_BUCKET)
  const fail = async (error: string, field?: string): Promise<SaveRewardResult> => {
    if (newPhoto) await photos.remove([newPhoto])
    return { error, field }
  }

  const parsed = parseReward(formData)
  if (parsed.error !== undefined) return fail(parsed.error, parsed.field)

  if (!id) {
    const { error } = await supabase.from('rewards').insert({ ...parsed.fields, photo_path: newPhoto })
    if (error) return fail('No se pudo crear el premio. Probá de nuevo.')
    done()
    return {}
  }

  if (!UUID_RE.test(id)) return fail('Faltan datos. Recargá la página.')
  const { data: current, error: readError } = await supabase.from('rewards').select('photo_path').eq('id', id).maybeSingle()
  if (readError) return fail('No se pudo guardar el premio. Probá de nuevo.')
  if (!current) return fail('Ese premio ya no existe. Recargá la página.')

  const photoPath = newPhoto ?? (formData.get('removePhoto') === 'on' ? null : current.photo_path)
  // El stock baja solo con cada canje: si no se tocó en el formulario, no se pisa con el número viejo.
  const { stock, ...fields } = parsed.fields
  const stockChanged = String(formData.get('stock') ?? '').trim() !== String(formData.get('stockBefore') ?? '')
  const { data: saved, error } = await supabase
    .from('rewards')
    .update({ ...fields, ...(stockChanged ? { stock } : {}), photo_path: photoPath })
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error || !saved) return fail('No se pudo guardar el premio. Probá de nuevo.')

  if (current.photo_path && current.photo_path !== photoPath) await photos.remove([current.photo_path])
  done()
  return {}
}

/** Pausar (deja de verse en la web y de salir en la caja) o volver a activar. */
export async function setRewardActive(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  const active = String(formData.get('active') ?? '')
  if (!UUID_RE.test(id) || (active !== 'si' && active !== 'no')) return { error: 'Faltan datos. Recargá la página.' }

  const { data, error } = await supabase
    .from('rewards')
    .update({ is_active: active === 'si' })
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error) return { error: 'No se pudo cambiar el premio. Probá de nuevo.' }
  if (!data) return { error: 'Ese premio ya no existe. Recargá la página.' }
  done()
  return {}
}

/** Elimina el premio y su foto. Los canjes ya hechos guardan su propia copia. */
export async function deleteReward(formData: FormData): Promise<{ error?: string }> {
  const supabase = await requireOrganizer()
  const id = String(formData.get('id') ?? '')
  if (!UUID_RE.test(id)) return { error: 'Faltan datos. Recargá la página.' }

  const { data: deleted, error } = await supabase.from('rewards').delete().eq('id', id).select('photo_path').maybeSingle()
  if (error) return { error: 'No se pudo eliminar el premio. Probá de nuevo.' }
  if (deleted?.photo_path) await supabase.storage.from(REWARD_PHOTOS_BUCKET).remove([deleted.photo_path])
  done()
  return {}
}
