'use client'

import { useActionState, useState } from 'react'
import { transferPurchasedTicket, type TransferState } from '@/actions/sales'
import { SubmitButton } from '@/components/SubmitButton'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Pasar una entrada comprada a otra persona: le llega por mail y a su cuenta (si no tiene, se le crea).
 * No se puede deshacer: antes de pasarla se muestra a quién va.
 */
export function TransferTicket({ ticketId }: { ticketId: string }) {
  const [state, formAction] = useActionState<TransferState, FormData>(transferPurchasedTicket, {})
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [checking, setChecking] = useState(false)
  // Al corregir los datos, el error del intento anterior ya no corresponde.
  const [corrected, setCorrected] = useState<TransferState | null>(null)
  const [error, setError] = useState<string | null>(null)

  function check(e: React.FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2) return setError('Escribí el nombre de la persona.')
    if (!EMAIL_RE.test(email.trim())) return setError('Ese email no parece válido.')
    setError(null)
    setChecking(true)
  }

  return (
    <details className="transfer">
      <summary>Pasar a otra persona</summary>
      {checking ? (
        <form action={formAction} className="transfer-form">
          <input type="hidden" name="ticketId" value={ticketId} />
          <input type="hidden" name="name" value={name} />
          <input type="hidden" name="email" value={email} />
          <p role="status">
            Le pasás esta entrada a <strong>{name.trim()}</strong> ({email.trim()}). Le llega un QR nuevo por mail y el tuyo deja de
            servir. No se puede deshacer.
          </p>
          {state.error && state !== corrected && <p className="form-error" role="alert">{state.error}</p>}
          <SubmitButton className="btn btn-primary btn-block" pendingText="Pasando…">Sí, pasar entrada</SubmitButton>
          <button type="button" className="btn btn-secondary btn-block" onClick={() => { setCorrected(state); setChecking(false) }}>Corregir</button>
        </form>
      ) : (
        <form onSubmit={check} className="transfer-form" noValidate>
          <input className="input" placeholder="Nombre y apellido" autoComplete="off" maxLength={80} aria-label="Nombre de la persona" value={name} onChange={(e) => setName(e.target.value)} />
          <input type="email" inputMode="email" className="input" placeholder="Su email" autoComplete="off" autoCapitalize="none" aria-label="Email de la persona" value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-secondary btn-block">Continuar</button>
        </form>
      )}
    </details>
  )
}
