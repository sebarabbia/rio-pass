import Link from 'next/link'
import { Suspense } from 'react'
import { logout } from '@/app/auth/actions'
import { Logo } from '@/components/Logo'
import { RiverLine } from '@/components/RiverLine'
import { getCurrentUser } from '@/lib/auth'
import { panelAccess } from '@/lib/panel'
import { PanelNav } from '../_components/PanelNav'

// Estructura del panel: barra lateral fija (en el celular, barra de arriba) y el contenido.
// El permiso de cada página se verifica en la página (requireStaff). El menú, además,
// solo se manda a organizadores: una cuenta de cliente que abre /panel no ve sus secciones.
export default function PanelAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pn">
      <aside className="pn-side">
        <Link href="/panel/eventos" className="pn-brand" aria-label="Panel de Rio, eventos">
          <Logo className="pn-brand-logo" title="" />
          <span className="pn-brand-word">Panel</span>
        </Link>
        <Suspense fallback={<nav className="pn-nav" aria-hidden="true" />}>
          <StaffNav />
        </Suspense>
        <div className="pn-side-foot">
          <RiverLine className="pn-side-river" />
          <div className="pn-side-links">
            <Link href="/panel/puerta">Puerta</Link>
            <Link href="/" className="pn-hide-sm">Ver la web</Link>
          </div>
          <Suspense fallback={<div className="pn-me" aria-hidden="true" />}>
            <Me />
          </Suspense>
        </div>
      </aside>
      <main className="pn-main" id="contenido">
        {children}
      </main>
    </div>
  )
}

async function StaffNav() {
  const user = await getCurrentUser()
  if (panelAccess(user) !== 'organizador') return <nav className="pn-nav" aria-hidden="true" />
  return <PanelNav />
}

async function Me() {
  const user = await getCurrentUser()
  if (!user) return null
  return (
    <div className="pn-me">
      <p className="pn-me-name">{user.fullName || 'Sin nombre'}</p>
      {user.email && <p className="pn-me-mail">{user.email}</p>}
      <form action={logout} className="pn-side-links">
        <input type="hidden" name="from" value="panel" />
        <button type="submit">Salir</button>
      </form>
    </div>
  )
}
