'use client'

import { useActionState, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { confirmSignup, resendSignupCode, signup, type AuthFormState } from '@/app/auth/actions'
import { AuthSwitchLink } from '@/components/AuthSwitchLink'
import { PasswordInput } from '@/components/PasswordInput'
import { SubmitButton } from '@/components/SubmitButton'

export function RegisterForm() {
  const [state, formAction] = useActionState<AuthFormState, FormData>(signup, {})
  const next = useSearchParams().get('next') ?? '/cuenta'
  const formRef = useRef<HTMLFormElement>(null)

  // El error se ve al lado del campo que hay que corregir.
  useEffect(() => {
    if (state.field) formRef.current?.querySelector<HTMLInputElement>(`#${state.field}`)?.focus()
  }, [state])
  const invalid = (field: string) => (state.field === field ? { 'aria-invalid': true, 'aria-describedby': `${field}-error` } : {})
  const errorFor = (field: string) =>
    state.field === field && (
      <p id={`${field}-error`} className="form-error" role="alert">
        {state.error}
        {state.exists && (
          <>
            {' '}
            <AuthSwitchLink href="/ingresar">Ingresá</AuthSwitchLink> o, si te regalaron un QR, <AuthSwitchLink href="/activar">activala</AuthSwitchLink>.
          </>
        )}
      </p>
    )

  if (state.confirmEmail) return <CodeForm email={state.confirmEmail} next={next} />

  return (
    <form ref={formRef} action={formAction} className="card form-card" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="fullName">Nombre y apellido</label>
        <input
          id="fullName"
          name="fullName"
          className="input"
          autoComplete="name"
          autoCapitalize="words"
          maxLength={80}
          defaultValue={state.fields?.fullName}
          required
          {...invalid('fullName')}
        />
        {errorFor('fullName')}
      </div>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          className="input"
          autoComplete="email"
          inputMode="email"
          defaultValue={state.fields?.email}
          required
          {...invalid('email')}
        />
        {errorFor('email')}
      </div>
      <div className="field">
        <label htmlFor="phone">
          Celular <span className="optional">(opcional)</span>
        </label>
        <input
          id="phone"
          name="phone"
          type="tel"
          className="input"
          autoComplete="tel"
          inputMode="tel"
          placeholder="343 456 7890"
          maxLength={30}
          defaultValue={state.fields?.phone}
          {...invalid('phone')}
        />
        {errorFor('phone')}
      </div>
      <div className="field">
        <label htmlFor="password">Contraseña</label>
        <PasswordInput id="password" autoComplete="new-password" minLength={8} describedBy="password-hint" />
        {errorFor('password') || <p id="password-hint" className="hint">Mínimo 8 caracteres.</p>}
      </div>
      {state.error && !state.field && <p className="form-error" role="alert">{state.error}</p>}
      <SubmitButton pendingText="Creando cuenta…">Crear cuenta</SubmitButton>
    </form>
  )
}

/** Segundo paso, solo al crear la cuenta: el código que llegó por mail. */
function CodeForm({ email, next }: { email: string; next: string }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(confirmSignup, {})
  const [again, resendAction] = useActionState<AuthFormState, FormData>(resendSignupCode, {})
  // Se muestra lo último que pasó: el error del código o el aviso del reenvío.
  const error = state.error ?? again.error

  return (
    <div className="card form-card">
      <form action={formAction} className="form-card" noValidate>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="email" value={email} />
        <p className="card-title">Revisá tu mail</p>
        <div className="field">
          <label htmlFor="code">Código que te mandamos a {email}</label>
          <input
            id="code"
            name="code"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={8}
            autoFocus
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'code-error' : undefined}
          />
          {error && <p id="code-error" className="form-error" role="alert">{error}</p>}
          {!error && again.message && <p className="hint" role="status">{again.message}</p>}
        </div>
        <SubmitButton pendingText="Confirmando…">Confirmar</SubmitButton>
      </form>
      <form action={resendAction}>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="email" value={email} />
        <SubmitButton pendingText="Enviando…" className="btn btn-secondary btn-block">Mandame otro código</SubmitButton>
      </form>
    </div>
  )
}
