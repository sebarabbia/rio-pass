import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AuthSwitchLink } from '@/components/AuthSwitchLink'
import { RecoverForm } from './RecoverForm'

export const metadata: Metadata = { title: 'Recuperar contraseña' }

export default function RecoverPage() {
  return (
    <div className="page narrow">
      <h1 className="page-title">¿Olvidaste tu contraseña?</h1>
      <p className="muted page-lead">Escribí tu email y te mandamos un link para elegir una nueva. Tus entradas y tus puntos siguen ahí.</p>
      <Suspense fallback={null}>
        <RecoverForm />
      </Suspense>
      <p className="form-footnote">
        ¿Te acordaste?{' '}
        <Suspense fallback={<a href="/ingresar">Ingresá</a>}>
          <AuthSwitchLink href="/ingresar">Ingresá</AuthSwitchLink>
        </Suspense>
      </p>
    </div>
  )
}
