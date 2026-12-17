'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { useSearchParams } from 'next/navigation'
import { login, type AuthFormState } from '@/app/auth/actions'
import { PasswordInput } from '@/components/PasswordInput'
import { SubmitButton } from '@/components/SubmitButton'
import { safePanelNext } from '../../_components/panel-next'

export function PanelLoginForm() {
  const params = useSearchParams()
  const [state, formAction] = useActionState<AuthFormState, FormData>(login, {})
  const linkError = params.get('error') === 'link'

  return (
    <form action={formAction} className="pn-form" noValidate>
      <input type="hidden" name="next" value={safePanelNext(params.get('next'))} />
      <label className="pn-field">
        <span>Email</span>
        <input
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          defaultValue={state.fields?.email}
          required
        />
      </label>
      <div className="pn-field">
        <div className="pn-label-row">
          <label htmlFor="pn-password" className="pn-label">Contraseña</label>
          <Link href="/recuperar" className="pn-link pn-small">¿Olvidaste tu contraseña?</Link>
        </div>
        <PasswordInput id="pn-password" autoComplete="current-password" />
      </div>
      {linkError && !state.error && (
        <p className="pn-error" role="alert">El link venció o ya se usó. Ingresá con tu email y contraseña.</p>
      )}
      {state.error && <p className="pn-error" role="alert">{state.error}</p>}
      <SubmitButton pendingText="Ingresando…" className="pn-btn is-block">
        Ingresar
      </SubmitButton>
    </form>
  )
}
