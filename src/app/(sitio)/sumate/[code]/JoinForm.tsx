'use client'

import { useActionState, useEffect, useRef } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { joinRrpp, type JoinState } from './actions'

export function JoinForm({ code, fullName, phone }: { code: string; fullName: string; phone: string }) {
  const [state, formAction] = useActionState<JoinState, FormData>(joinRrpp, {})
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.field) formRef.current?.querySelector<HTMLInputElement>(`#${state.field}`)?.focus()
  }, [state])
  const invalid = (field: string) => (state.field === field ? { 'aria-invalid': true, 'aria-describedby': `${field}-error` } : {})
  const errorFor = (field: string) =>
    state.field === field && (
      <p id={`${field}-error`} className="form-error" role="alert">
        {state.error}
      </p>
    )

  return (
    <form ref={formRef} action={formAction} className="card form-card" noValidate>
      <input type="hidden" name="code" value={code} />
      <div className="field">
        <label htmlFor="fullName">Nombre y apellido</label>
        <input
          id="fullName"
          name="fullName"
          className="input"
          autoComplete="name"
          autoCapitalize="words"
          maxLength={80}
          defaultValue={state.fields?.fullName ?? fullName}
          required
          {...invalid('fullName')}
        />
        {errorFor('fullName')}
      </div>
      <div className="field">
        <label htmlFor="phone">Celular</label>
        <input
          id="phone"
          name="phone"
          type="tel"
          className="input"
          autoComplete="tel"
          inputMode="tel"
          placeholder="343 456 7890"
          maxLength={30}
          defaultValue={state.fields?.phone ?? phone}
          required
          {...invalid('phone')}
        />
        {errorFor('phone')}
      </div>
      <div className="field">
        <label htmlFor="instagram">Usuario de Instagram</label>
        <input
          id="instagram"
          name="instagram"
          className="input"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="@usuario"
          maxLength={200}
          defaultValue={state.fields?.instagram}
          required
          {...invalid('instagram')}
        />
        {errorFor('instagram')}
      </div>
      {state.error && !state.field && <p className="form-error" role="alert">{state.error}</p>}
      <SubmitButton pendingText="Sumándote…">Sumarme</SubmitButton>
    </form>
  )
}
