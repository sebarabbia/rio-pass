import { NextResponse, type NextRequest } from 'next/server'
import { otherHostUrl } from '@/lib/admin-host'
import { updateSession } from '@/lib/supabase/proxy'

export async function proxy(request: NextRequest) {
  // El panel en admin.<dominio> y el resto en el sitio (solo si está definida ADMIN_HOST).
  const other = otherHostUrl(request)
  if (other) {
    const headers = { 'Cache-Control': 'no-store' }
    // Un <Link> pide la página con fetch, y el navegador no deja seguirlo a otra dirección. Con una
    // respuesta vacía, Next abre el link como uno común, que vuelve a pasar por acá y sí se redirige.
    if (request.headers.get('sec-fetch-mode') === 'cors') return new NextResponse(null, { status: 204, headers })
    return NextResponse.redirect(other, { status: 307, headers })
  }
  return updateSession(request)
}

export const config = {
  matcher: [
    // Todo menos archivos estáticos e imágenes.
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|sw.js|lector/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest)$).*)',
  ],
}
