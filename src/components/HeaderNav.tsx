'use client'

import { usePathname } from 'next/navigation'
import { Link } from '@/components/Link'

const LINKS = [
  { href: '/#eventos', section: '/eventos', label: 'Fechas' },
  { href: '/rewards', section: '/rewards', label: 'Rewards' },
]

const isIn = (pathname: string, section: string) => pathname === section || pathname.startsWith(`${section}/`)

/** Los links del menú sin marcar dónde estás: lo que se ve mientras se resuelve la dirección. */
export function HeaderLinks({ pathname = '' }: { pathname?: string }) {
  return LINKS.map(({ href, section, label }) => (
    <Link key={href} href={href} className="topbar-link" aria-current={isIn(pathname, section) ? 'true' : undefined}>
      {label}
    </Link>
  ))
}

export function HeaderNav() {
  return <HeaderLinks pathname={usePathname()} />
}

export function HeaderStaffLink() {
  const current = isIn(usePathname(), '/rrpp')
  return <Link href="/rrpp" className="topbar-link" aria-current={current ? 'true' : undefined}>RRPP</Link>
}

/** Con sesión: la inicial (en el celular, sola) lleva a la cuenta, donde están los QR. */
export function HeaderAccountLink({ initial }: { initial: string }) {
  const current = isIn(usePathname(), '/cuenta')
  return (
    <Link href="/cuenta" className="topbar-me" aria-current={current ? 'true' : undefined}>
      <span className="topbar-me-label">Mi cuenta</span>
      <span className="topbar-initial" aria-hidden="true">
        {initial || (
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="10" cy="6.5" r="3.5" />
            <path d="M3 17.5c.8-3.4 3.6-5 7-5s6.2 1.6 7 5" />
          </svg>
        )}
      </span>
    </Link>
  )
}
