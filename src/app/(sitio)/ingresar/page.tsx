import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { AuthChoice } from '@/components/AuthChoice'
import { AuthSwitchLink } from '@/components/AuthSwitchLink'
import { PageLoading } from '@/components/PageStates'
import { isBuying } from '@/lib/auth-errors'
import { googleEnabled } from '@/lib/auth-providers'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Ingresar' }

export default function LoginPage(props: PageProps<'/ingresar'>) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Login {...props} />
    </Suspense>
  )
}

async function Login({ searchParams }: PageProps<'/ingresar'>) {
  const [{ next }, google] = await Promise.all([searchParams, googleEnabled()])
  const buying = isBuying(next)
  return (
    <div className="page narrow">
      <h1 className="page-title">{buying ? 'Ingresá para seguir con tu compra' : 'Ingresar'}</h1>
      <AuthChoice google={google} emailLabel="Prefiero usar email y contraseña">
        <LoginForm />
      </AuthChoice>
      <AuthSwitchLink href="/registro" className="btn btn-secondary btn-block">
        {buying ? 'Es mi primera vez' : 'Crear cuenta'}
      </AuthSwitchLink>
      {!buying && (
        <p className="form-footnote">
          ¿Te regalaron un QR? <Link href="/activar">Activá tu cuenta</Link>
        </p>
      )}
    </div>
  )
}
