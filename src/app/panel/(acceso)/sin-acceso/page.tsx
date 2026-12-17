import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { logout } from '@/app/auth/actions'
import { getCurrentUser, hasRole } from '@/lib/auth'
import { panelAccess, panelHome } from '@/lib/panel'

export const metadata: Metadata = { title: 'Sin acceso al panel' }

export default function NoAccessPage() {
  return (
    <Suspense fallback={null}>
      <NoAccess />
    </Suspense>
  )
}

async function NoAccess() {
  const user = await getCurrentUser()
  if (!user) redirect('/panel/ingresar')
  const access = panelAccess(user)
  if (access) redirect(panelHome(access))
  const isRrpp = hasRole(user, 'rrpp')

  return (
    <>
      <div className="pn-stack">
        <h1 className="pn-title">Esta cuenta no usa el panel</h1>
        <p className="pn-sub">
          Entraste como {user.email ?? user.fullName}. El panel es para organizadores y para validar QR en la puerta.
          {isRrpp ? ' Tus invitaciones de RRPP siguen en Rio Pass.' : ' Si te tienen que dar acceso, pedíselo a un organizador.'}
        </p>
      </div>
      <div className="pn-actions">
        <Link href={isRrpp ? '/rrpp' : '/cuenta'} className="pn-btn">
          {isRrpp ? 'Ir a mis invitaciones' : 'Ir a mi cuenta'}
        </Link>
        <form action={logout}>
          <input type="hidden" name="from" value="panel" />
          <button type="submit" className="pn-btn is-secondary">Entrar con otra cuenta</button>
        </form>
      </div>
    </>
  )
}
