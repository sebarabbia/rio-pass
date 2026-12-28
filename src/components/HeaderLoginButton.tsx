'use client'

import { Link } from '@/components/Link'
import { usePathname } from 'next/navigation'

const AUTH_PAGES = ['/ingresar', '/registro', '/recuperar', '/activar']

/** "Ingresar" del header: no se muestra en las propias pantallas de ingreso. */
export function HeaderLoginButton() {
  const pathname = usePathname()
  if (AUTH_PAGES.includes(pathname)) return null
  // Desde una fecha (o un link de amigos o de inscripción) se vuelve ahí. Sin #entradas: no se sabe si está comprando (ver isBuying).
  const href = /^\/(eventos|amigos|sumate)\//.test(pathname) ? `/ingresar?next=${encodeURIComponent(pathname)}` : '/ingresar'
  return (
    <Link href={href} className="btn btn-secondary btn-sm">
      Ingresar
    </Link>
  )
}
