import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { HeaderLoginButton } from '@/components/HeaderLoginButton'
import { Logo } from '@/components/Logo'
import { getCurrentUser, hasRole } from '@/lib/auth'

export function SiteHeader() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand" aria-label="Rio, inicio">
          <Logo className="brand-logo" />
        </Link>
        <nav className="nav" aria-label="Principal">
          {/* En celulares angostos se esconde si no entra (ver rewards.css): siempre está en el pie. */}
          <Link href="/rewards" className="nav-link nav-rewards">Rewards</Link>
          {/* La parte que depende de la sesión se resuelve aparte para no frenar la página. */}
          <Suspense fallback={<span className="nav-placeholder" aria-hidden="true" />}>
            <HeaderAuth />
          </Suspense>
        </nav>
      </div>
    </header>
  )
}

async function HeaderAuth() {
  const user = await getCurrentUser()
  if (!user) return <HeaderLoginButton />
  // El panel de organizadores y la puerta viven aparte (/panel): el sitio público solo
  // muestra el acceso de RRPP, que trabaja desde acá. Un cliente no ve ninguno.
  const staffLink = hasRole(user, 'rrpp') ? { href: '/rrpp', label: 'RRPP' } : null
  return (
    <>
      {staffLink && (
        <Link href={staffLink.href} className="nav-link nav-staff">{staffLink.label}</Link>
      )}
      <Link href="/cuenta" className="btn btn-secondary btn-sm">
        Mi cuenta
      </Link>
    </>
  )
}
