import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { HeaderLoginButton } from '@/components/HeaderLoginButton'
import { HeaderAccountLink, HeaderLinks, HeaderNav, HeaderStaffLink } from '@/components/HeaderNav'
import { Logo } from '@/components/Logo'
import { getCurrentUser, hasRole } from '@/lib/auth'

export function SiteHeader() {
  return (
    <header className="topbar">
      <a href="#contenido" className="topbar-skip">Ir al contenido</a>
      <div className="topbar-inner">
        <Link href="/" className="topbar-logo" aria-label="Rio, inicio">
          <Logo title="" />
        </Link>
        <nav className="topbar-nav" aria-label="Principal">
          <Suspense fallback={<HeaderLinks />}>
            <HeaderNav />
          </Suspense>
          {/* La parte que depende de la sesión se resuelve aparte para no frenar la página. */}
          <Suspense fallback={null}>
            <HeaderStaff />
          </Suspense>
        </nav>
        <div className="topbar-account">
          <Suspense fallback={null}>
            <HeaderAccount />
          </Suspense>
        </div>
      </div>
    </header>
  )
}

/** El panel de organizadores y la puerta viven aparte (/panel): acá solo se muestra el acceso de RRPP, y solo a un RRPP. */
async function HeaderStaff() {
  return hasRole(await getCurrentUser(), 'rrpp') ? <HeaderStaffLink /> : null
}

async function HeaderAccount() {
  const user = await getCurrentUser()
  if (!user) return <HeaderLoginButton />
  const [initial = ''] = user.fullName.trim()
  return <HeaderAccountLink initial={initial.toLocaleUpperCase('es-AR')} />
}
