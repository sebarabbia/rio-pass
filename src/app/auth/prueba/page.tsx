import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Logo } from '@/components/Logo'
import { getCurrentUser } from '@/lib/auth'
import { firstName } from '@/lib/format'
import { EnterForm } from './EnterForm'
import { isTestCode, isTestRole, TEST_ROLES } from './roles'

export const metadata: Metadata = {
  title: 'Prueba',
  description: 'Para entrar a la fecha de prueba.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer', // la dirección lleva el código
}

/**
 * Adonde llevan el QR y el link de «Entrar como». Abrirla no gasta el código: lo gasta el botón. Así la
 * vista previa de un chat no deja afuera a quien lo recibe. Vive en /auth porque es lo que atienden las
 * dos direcciones, la del sitio y la del panel (ver lib/admin-host.ts).
 */
export default function EnterTestPage({ searchParams }: PageProps<'/auth/prueba'>) {
  return (
    <main className="main">
      <div className="page narrow center">
        <Logo className="hero-logo" />
        <Suspense fallback={null}>
          <Enter searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  )
}

async function Enter({ searchParams }: { searchParams: PageProps<'/auth/prueba'>['searchParams'] }) {
  const { rol, c, usado, error } = await searchParams
  if (usado || !isTestRole(rol) || !isTestCode(c)) {
    return (
      <>
        <h1 className="page-title">{usado ? 'Este link ya se usó' : 'Este link no sirve'}</h1>
        <p className="muted">Pedí otro en el panel, en Prueba.</p>
      </>
    )
  }

  const user = await getCurrentUser()
  return (
    <>
      <h1 className="page-title">Prueba</h1>
      {user && !user.isTest && (
        <p>Estás como {firstName(user.fullName) || user.email}. Al entrar se cierra tu sesión en este navegador.</p>
      )}
      {error && <p className="form-error" role="alert">No se pudo entrar. Probá de nuevo.</p>}
      <EnterForm role={rol} code={c} label={`Entrar como ${TEST_ROLES[rol].label}`} />
    </>
  )
}
