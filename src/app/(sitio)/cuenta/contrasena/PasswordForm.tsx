'use client'

import { Link } from '@/components/Link'
import { useSearchParams } from 'next/navigation'
import { useActionState, useState } from 'react'
import { updatePassword, type AuthFormState } from '@/app/auth/actions'
import { PasswordInput } from '@/components/PasswordInput'
import { SubmitButton } from '@/components/SubmitButton'
import { safeNext } from '@/lib/auth-errors'

export function PasswordForm() {
  const [state, formAction] = useActionState<AuthFormState, FormData>(updatePassword, {})

  const next = safeNext(useSearchParams().get('next'))
  const [mistake, setMistake] = useState<string | null>(null)
  const error = mistake ?? state.error

  // Se revisa antes de enviar: al enviar, los dos campos se vacían.
  function check(e: React.FormEvent<HTMLFormElement>) {
    const data = new FormData(e.currentTarget)
    const password = String(data.get('password') ?? '')
    const problem = password.length < 8 ? 'La contraseña tiene que tener al menos 8 caracteres.' : password !== data.get('confirm') ? 'Las dos contraseñas no coinciden.' : null
    setMistake(problem)
    if (problem) e.preventDefault()
  }

  if (state.message) {
    return (
      <div className="card form-card" role="status">
        <p className="card-title">{state.message}</p>
        <Link href={next} className="btn btn-primary btn-block">{next === '/cuenta' ? 'Ir a mi cuenta' : 'Seguir'}</Link>
      </div>
    )
  }

  return (
    <form action={formAction} onSubmit={check} className="card form-card" noValidate>
      <div className="field">
        <label htmlFor="password">Contraseña nueva</label>
        <PasswordInput id="password" autoComplete="new-password" minLength={8} describedBy="password-hint" />
        <p id="password-hint" className="hint">Mínimo 8 caracteres.</p>
      </div>
      <div className="field">
        <label htmlFor="confirm">Repetila</label>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={8} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <SubmitButton pendingText="Guardando…">Guardar contraseña</SubmitButton>
    </form>
  )
}
