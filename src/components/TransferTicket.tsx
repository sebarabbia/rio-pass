'use client'

import { useActionState, useState } from 'react'
import { transferTicketTo, type TransferState } from '@/actions/sales'
import { SubmitButton } from '@/components/SubmitButton'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Transferir una entrada o una invitación a otra persona: le llega por mail y a su cuenta (si no tiene, se le crea).
 * Lo comprado no se puede deshacer: antes de pasarla se muestra a quién va.
 */
export function TransferTicket({ ticketId, undo = false }: { ticketId: string; /** Es uno de los suyos de RRPP: si lo anula, le vuelve. */ undo?: boolean }) {
  const [state, formAction] = useActionState<TransferState, FormData>(transferTicketTo, {})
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
      <summary>Transferir</summary>
      {checking ? (
        <form action={formAction} className="transfer-form">
          <input type="hidden" name="ticketId" value={ticketId} />
          <input type="hidden" name="name" value={name} />
          <input type="hidden" name="email" value={email} />
          <p role="status">
            Le transferís este QR a <strong>{name.trim()}</strong> ({email.trim()}). Le llega un QR nuevo por mail y el tuyo deja de
            servir. {undo ? 'Si te equivocás, lo anulás desde Mis QR de RRPP y te vuelve.' : 'No se puede deshacer.'}
          </p>
          {state.error && state !== corrected && <p className="form-error" role="alert">{state.error}</p>}
          <SubmitButton className="btn btn-primary btn-block" pendingText="Transfiriendo…">Sí, transferir</SubmitButton>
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
