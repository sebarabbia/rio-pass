'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

// Íconos de trazo fino (24×24), decorativos: el texto del link nombra la sección.
const ICONS = {
  eventos: <path d="M4 7h16M4 7v12h16V7M4 7V5h16v2M8 3v4M16 3v4M8 12h3M8 16h3M14 12h2" />,
  rrpp: <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c1.7.8 2.8 2.6 3 5.2" />,
  usuarios: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5" />,
  puntos: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" />,
} as const

const ITEMS = [
  { key: 'eventos', href: '/panel/eventos', label: 'Eventos' },
  { key: 'rrpp', href: '/panel/rrpp', label: 'RRPP' },
  { key: 'usuarios', href: '/panel/usuarios', label: 'Usuarios' },
  { key: 'puntos', href: '/panel/puntos', label: 'Puntos' },
] as const

/** Menú con la sección actual marcada (lee la URL: va dentro de <Suspense>). */
export function PanelNav() {
  const pathname = usePathname()
  return (
    <nav className="pn-nav" aria-label="Secciones del panel">
      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
        return (
          <Link key={item.key} href={item.href} aria-current={active ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICONS[item.key]}
            </svg>
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
