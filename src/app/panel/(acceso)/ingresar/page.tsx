import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { GoogleButton } from '@/components/GoogleButton'
import { getCurrentUser } from '@/lib/auth'
import { googleEnabled } from '@/lib/auth-providers'
import { panelAccess, panelHome } from '@/lib/panel'
import { safePanelNext } from '../../_components/panel-next'
import { PanelLoginForm } from './PanelLoginForm'

export const metadata: Metadata = { title: 'Ingresar al panel' }

export default function PanelLoginPage({ searchParams }: PageProps<'/panel/ingresar'>) {
  return (
    <>
      <div className="pn-stack">
        <h1 className="pn-title">Ingresar al panel</h1>
        <p className="pn-sub">Para organizadores y para quienes validan los QR en la puerta.</p>
      </div>
      <Suspense fallback={<div style={{ minHeight: 260 }} aria-hidden="true" />}>
        <LoginOptions searchParams={searchParams} />
      </Suspense>
      <p className="pn-small pn-muted">
        ¿Venís a comprar o a ver tus QR? <Link href="/ingresar" className="pn-link">Entrá a Rio Pass</Link>
      </p>
    </>
  )
}

async function LoginOptions({ searchParams }: { searchParams: PageProps<'/panel/ingresar'>['searchParams'] }) {
  const params = await searchParams
  const next = safePanelNext(typeof params.next === 'string' ? params.next : null)
  const user = await getCurrentUser()
  // Con la sesión ya abierta no hace falta el formulario: cada cuenta va a su parte.
  if (user) redirect(next === '/panel' ? panelHome(panelAccess(user)) : next)

  const google = await googleEnabled()
  const failed = params.error === 'google'
  return (
    <div className="pn-stack">
      {failed && (
        <p className="pn-error" role="alert">
          No se pudo entrar con Google. Probá de nuevo o usá tu email y contraseña.
        </p>
      )}
      {google && (
        <>
          <GoogleButton next={next} />
          <p className="pn-or">o con email</p>
        </>
      )}
      <PanelLoginForm />
    </div>
  )
}
