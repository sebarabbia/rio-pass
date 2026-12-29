import type { EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { safeNext } from '@/lib/auth-errors'
import { createClient } from '@/lib/supabase/server'

/**
 * Destino del link de confirmación que manda Supabase por mail y de la vuelta del
 * ingreso con Google (`via=google`, ver GoogleButton).
 * Soporta los dos formatos: `?code=` (plantilla por defecto y Google, flujo PKCE) y
 * `?token_hash=&type=` (plantilla personalizada, funciona desde cualquier dispositivo).
 * Si Google o Supabase devuelven `?error=` (por ejemplo, la persona canceló), no hay
 * código para canjear y vuelve a /ingresar con el aviso.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  const type = params.get('type') as EmailOtpType | null
  const next = safeNext(params.get('next'))
  const viaGoogle = params.get('via') === 'google'

  // El registro se confirma al tocar el botón de /confirmar, no al abrir el link.
  if (tokenHash && type === 'signup') {
    const page = new URL('/confirmar', request.nextUrl.origin)
    page.searchParams.set('token_hash', tokenHash)
    if (next !== '/cuenta') page.searchParams.set('next', next)
    return NextResponse.redirect(page)
  }

  const supabase = await createClient()
  let ok = false
  if (params.has('error')) {
    // Canceló en Google o el proveedor falló: no hay nada que canjear.
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error
  }

  // `next` ya pasó por safeNext (ruta interna) y puede traer ?query o #ancla (por
  // ejemplo /eventos/x#entradas): se resuelve entero, no solo como pathname.
  if (ok) return NextResponse.redirect(new URL(next, request.nextUrl.origin))

  // Si venía del panel, se reintenta en el ingreso del panel.
  const fromPanel = next === '/panel' || next.startsWith('/panel/')
  const destination = new URL(fromPanel ? '/panel/ingresar' : '/ingresar', request.nextUrl.origin)
  destination.searchParams.set('error', viaGoogle ? 'google' : 'link')
  // Para que al reintentar vuelva a donde iba (por ejemplo, a comprar).
  if (next !== '/cuenta') destination.searchParams.set('next', next)
  return NextResponse.redirect(destination)
}
