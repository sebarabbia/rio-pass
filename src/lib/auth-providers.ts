import 'server-only'
import { cacheLife } from 'next/cache'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase/config'

/**
 * Si el ingreso con Google está activado en Supabase (Authentication → Providers).
 * Mientras no lo esté, la web no muestra el botón; al activarlo aparece solo en un
 * par de minutos, sin volver a publicar.
 */
export async function googleEnabled(): Promise<boolean> {
  'use cache'
  cacheLife('minutes')
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return false
    const settings = (await res.json()) as { external?: { google?: boolean } }
    return settings.external?.google === true
  } catch {
    return false
  }
}
