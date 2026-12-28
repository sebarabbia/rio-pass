'use server'

import { redirect, RedirectType } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type JoinState = {
  error?: string
  /** Qué campo hay que corregir: el error se muestra ahí. */
  field?: 'fullName' | 'instagram' | 'phone'
  fields?: { fullName: string; instagram: string; phone: string }
}

// La base valida todo (join_rrpp); acá solo se traduce.
const ERRORS: Record<string, Pick<JoinState, 'error' | 'field'>> = {
  nombre_invalido: { error: 'Escribí tu nombre y apellido.', field: 'fullName' },
  telefono_invalido: { error: 'Escribí tu celular con la característica.', field: 'phone' },
  instagram_invalido: { error: 'Escribí tu usuario de Instagram, por ejemplo @rioviernes.', field: 'instagram' },
  link_invalido: { error: 'Este link ya no está disponible. Pedile el nuevo a quien te lo pasó.' },
  otro_perfil: { error: 'Esta cuenta ya tiene otro perfil. Entrá con otra.' },
}

/** Suma como RRPP a quien está logueado, a cargo del organizador del link. */
export async function joinRrpp(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const code = String(formData.get('code') ?? '')
  const text = (name: string) => String(formData.get(name) ?? '').trim()
  const fields = { fullName: text('fullName'), instagram: text('instagram'), phone: text('phone') }
  await requireUser(`/sumate/${encodeURIComponent(code)}`)
  const supabase = await createClient()
  const { error } = await supabase.rpc('join_rrpp', {
    _code: code,
    _full_name: fields.fullName,
    _phone: fields.phone,
    _instagram: fields.instagram,
  })
  if (error) return { ...(ERRORS[error.message] ?? { error: 'No pudimos sumarte. Probá de nuevo.' }), fields }
  redirect('/rrpp', RedirectType.replace)
}
