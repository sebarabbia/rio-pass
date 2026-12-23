'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const AUTH_PAGES = ['/ingresar', '/registro', '/recuperar', '/activar']

/** "Ingresar" del header: no se muestra en las propias pantallas de ingreso. */
export function HeaderLoginButton() {
  const pathname = usePathname()
  if (AUTH_PAGES.includes(pathname)) return null
  // Desde una fecha se vuelve a la fecha: puede estar por comprar.
  const href = pathname.startsWith('/eventos/') ? `/ingresar?next=${encodeURIComponent(`${pathname}#entradas`)}` : '/ingresar'
  return (
    <Link href={href} className="btn btn-secondary btn-sm">
      Ingresar
    </Link>
  )
}
