'use client'

import { useSearchParams } from 'next/navigation'
import { GoogleButton } from '@/components/GoogleButton'
import { useEmbeddedBrowser } from '@/lib/embedded-browser'

/**
 * Con Google activado, es la opción principal (un toque, sin contraseña) y el
 * formulario de email queda plegado abajo. Sin Google, solo el formulario.
 */
export function AuthChoice({
  google,
  emailLabel,
  children,
}: {
  google: boolean
  emailLabel: string
  children: React.ReactNode
}) {
  const params = useSearchParams()
  const embedded = useEmbeddedBrowser()
  if (!google) return <>{children}</>

  // Dentro de Instagram & cía. Google no deja entrar: queda el formulario a mano y el aviso.
  if (embedded) {
    return (
      <>
        <p className="hint">
          Para entrar con Google, abrí esta página en Chrome o Safari (menú ⋯ → «Abrir en el navegador»). Si no, usá tu
          email:
        </p>
        {children}
      </>
    )
  }

  const error = params.get('error')
  return (
    <>
      <div className="card form-card auth-google">
        {error === 'google' && (
          <p className="form-error" role="alert">
            No pudimos completar el ingreso con Google. Probá de nuevo.
          </p>
        )}
        <GoogleButton next={params.get('next') ?? '/cuenta'} />
        <p className="hint">Un toque y listo: sin contraseña ni mail de confirmación.</p>
      </div>
      {/* Abierto si volvió por un link de mail vencido: el aviso está en el formulario. */}
      <details className="auth-more" open={error === 'link' || undefined}>
        <summary>{emailLabel}</summary>
        {children}
      </details>
    </>
  )
}
