import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { cache } from 'react'
import type { Database } from '@/lib/database.types'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase/config'

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * Usa la sesión del usuario (cookies), así que todas las consultas pasan por RLS
 * con sus permisos. Lee cookies: usarlo solo dentro de un <Suspense> o en acciones.
 * Al dibujar una página se arma uno solo por pedido (React cache): armarlo es lo que más
 * procesador gasta. En acciones y rutas, cada llamada arma el suyo, como siempre.
 */
export const createClient = cache(async () => {
  const cookieStore = await cookies()

  return createServerClient<Database>(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // Llamado desde un Server Component: se ignora porque el proxy
            // ya refresca la sesión en cada request.
          }
        },
      },
    },
  )
})
