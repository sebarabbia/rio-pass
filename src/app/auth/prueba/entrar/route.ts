import type { NextRequest } from 'next/server'
import { createPublicClient } from '@/lib/supabase/public'
import { createClient } from '@/lib/supabase/server'
import { isTestCode, isTestRole, TEST_ROLES } from '../roles'

/** Siempre a una ruta propia y fija, en la misma dirección en la que se abrió el link. */
const go = (path: string) =>
  new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })

const USED = '/auth/prueba?usado=1'

/** El botón de /auth/prueba: gasta el código y deja la sesión puesta. Solo para las tres cuentas de prueba. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  const role = form?.get('rol')
  const code = form?.get('c')
  if (!isTestRole(role) || !isTestCode(code)) return go('/auth/prueba')

  // Se canjea sin tocar las cookies: si la cuenta no es de prueba, la sesión que había queda como estaba.
  const fresh = createPublicClient()
  const { data, error } = await fresh.auth.verifyOtp({ type: 'magiclink', token_hash: code })
  if (error || !data.session || !data.user) {
    // Sin respuesta (o con demasiados intentos) el código sigue sirviendo.
    const retry = error && (!error.status || error.status >= 500 || error.status === 429)
    return go(retry ? `/auth/prueba?${new URLSearchParams({ rol: role, c: code, error: '1' })}` : USED)
  }

  const { data: profile } = await fresh.from('profiles').select('email, is_test').eq('id', data.user.id).maybeSingle()
  if (!profile?.is_test || profile.email !== TEST_ROLES[role].email) {
    await fresh.auth.signOut({ scope: 'local' })
    return go(USED)
  }

  let home = role === 'rrpp' ? '/rrpp' : '/panel/puerta'
  if (role === 'cliente') {
    // Directo adonde se compra.
    const { data: event } = await fresh.from('events').select('slug').eq('is_test', true).eq('status', 'publicado').maybeSingle()
    home = event ? `/eventos/${encodeURIComponent(event.slug)}` : '/cuenta'
  }

  const { access_token, refresh_token } = data.session
  const saved = await (await createClient()).auth.setSession({ access_token, refresh_token })
  return go(saved.error ? USED : home)
}
