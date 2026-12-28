import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Link } from '@/components/Link'
import { PageLoading } from '@/components/PageStates'
import { getCurrentUser, hasRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { JoinForm } from './JoinForm'

type Props = PageProps<'/sumate/[code]'>

// Es un link secreto: no va a los buscadores.
export const metadata: Metadata = {
  title: 'Sumate como RRPP',
  description: 'Inscribite como RRPP de Rio.',
  robots: { index: false, follow: false },
}

export default function JoinPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Join params={params} />
    </Suspense>
  )
}

async function Join({ params }: Pick<Props, 'params'>) {
  const { code } = await params
  const user = await getCurrentUser()

  if (hasRole(user, 'rrpp')) {
    return (
      <div className="page narrow center">
        <h1 className="page-title">Ya sos RRPP</h1>
        <Link href="/rrpp" className="btn btn-primary btn-block">Ir a mi panel</Link>
      </div>
    )
  }

  const supabase = await createClient()
  const { data: valid, error } = await supabase.rpc('rrpp_link_valid', { _code: code })
  if (error) throw new Error('No se pudo leer el link de inscripción')
  if (!valid) {
    return (
      <div className="page narrow center">
        <h1 className="page-title">Este link no está disponible</h1>
        <p className="muted">Pedile el nuevo a quien te lo pasó.</p>
      </div>
    )
  }

  if (!user) {
    const next = encodeURIComponent(`/sumate/${code}`)
    return (
      <div className="page narrow center">
        <h1 className="page-title">Sumate como RRPP</h1>
        <p className="muted page-lead">Primero, tu cuenta de Rio.</p>
        <Link href={`/registro?next=${next}`} className="btn btn-primary btn-block">Crear mi cuenta</Link>
        <p className="form-footnote">
          ¿Ya tenés cuenta? <Link href={`/ingresar?next=${next}`}>Ingresá</Link>
        </p>
      </div>
    )
  }

  if (user.isTest || user.roles.some((r) => r !== 'cliente')) {
    return (
      <div className="page narrow center">
        <h1 className="page-title">Esta cuenta ya tiene otro perfil</h1>
        <p className="muted">Para sumarte como RRPP, entrá con otra cuenta.</p>
      </div>
    )
  }

  return (
    <div className="page narrow">
      <h1 className="page-title">Sumate como RRPP</h1>
      <p className="muted page-lead">Con tu cuenta {user.email}</p>
      <JoinForm code={code} fullName={user.fullName} phone={user.phone ?? ''} />
    </div>
  )
}
