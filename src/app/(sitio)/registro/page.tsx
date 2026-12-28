import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthChoice } from '@/components/AuthChoice'
import { AuthSwitchLink } from '@/components/AuthSwitchLink'
import { PageLoading } from '@/components/PageStates'
import { isBuying, isJoining } from '@/lib/auth-errors'
import { googleEnabled } from '@/lib/auth-providers'
import { RegisterForm } from './RegisterForm'

export const metadata: Metadata = { title: 'Crear cuenta' }

export default function RegisterPage(props: PageProps<'/registro'>) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Register {...props} />
    </Suspense>
  )
}

async function Register({ searchParams }: PageProps<'/registro'>) {
  const [{ next }, google] = await Promise.all([searchParams, googleEnabled()])
  return (
    <div className="page narrow">
      <h1 className="page-title">Creá tu cuenta</h1>
      <p className="muted page-lead">
        {isBuying(next) ? 'Y seguís con tu compra.' : isJoining(next) ? 'Y seguís con tu inscripción como RRPP.' : 'Tenés tus entradas a mano y sumás puntos cada noche.'}
      </p>
      <AuthChoice google={google} emailLabel="Prefiero crearla con email y contraseña">
        <RegisterForm />
      </AuthChoice>
      <p className="form-footnote">
        ¿Ya tenés cuenta? <AuthSwitchLink href="/ingresar">Ingresá</AuthSwitchLink>
      </p>
    </div>
  )
}
