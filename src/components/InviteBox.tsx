'use client'

import { useState, useTransition } from 'react'
import { transferInvitation } from '@/actions/invitations'
import { Link } from '@/components/Link'
import { RewardModal, RewardModalTitle } from '@/components/RewardModal'
import { ShareInvitation } from '@/components/ShareInvitation'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Props = {
  eventId: string
  eventName: string
  when: string
  origin: string
  /** Los que le quedan sin usar ni transferir, del más viejo al más nuevo. */
  spares: { id: string; code: string }[]
  /** Cuenta de prueba: no salen mails. */
  isTest: boolean
  /** Viene de «Transferir» en un QR: abre la ventana con ese. */
  openId?: string | null
  /** La lista de QR ya desplegada. */
  expanded?: boolean
  /** Fuera de la página de la fecha: de qué fecha son. */
  label?: string
}

/** Los QR que le quedan al RRPP para invitar: transferir uno (y mandarlo por WhatsApp ahí mismo) o verlos. */
export function InviteBox({ eventId, eventName, when, origin, spares, isTest, openId, expanded = false, label }: Props) {
  const [ticketId, setTicketId] = useState<string | null>(() => spares.find((t) => t.id === openId)?.id ?? null)
  const [step, setStep] = useState<'datos' | 'confirmar'>('datos')
  const [done, setDone] = useState<{ name: string; code: string | null } | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function open(id: string) {
    setTicketId(id)
    setStep('datos')
    setDone(null)
    setName('')
    setEmail('')
    setError(null)
  }

  function close() {
    setTicketId(null)
    // Sin esto, al recargar se vuelve a abrir la ventana.
    if (openId) window.history.replaceState(null, '', window.location.pathname)
  }

  function check(e: React.FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2) return setError('Escribí el nombre de la persona.')
    if (!EMAIL_RE.test(email.trim())) return setError('Ese email no parece válido.')
    setError(null)
    setStep('confirmar')
  }

  function send() {
    if (!ticketId) return
    setError(null)
    start(async () => {
      try {
        const result = await transferInvitation(eventId, ticketId, name, email)
        if ('error' in result) setError(result.error)
        else setDone(result)
      } catch {
        setError('Se cortó la conexión. Fijate en tus invitados si llegó a transferirse.')
      }
    })
  }

  const n = spares.length

  return (
    <section className="card invite-box" aria-labelledby="para-invitar">
      {label && <p className="kicker">{label}</p>}
      <h2 id="para-invitar" className="card-title">
        {n === 0 ? 'No te quedan QR para invitar' : n === 1 ? 'Te queda 1 QR para invitar' : `Te quedan ${n} QR para invitar`}
      </h2>
      {n > 0 && (
        <>
          <p className="muted small">Transferilos: así tu invitado suma sus puntos.</p>
          {/* El último: si mostró alguno en captura, seguramente fue uno de los primeros. */}
          <button type="button" className="btn btn-primary btn-block" onClick={() => open(spares[n - 1].id)}>Transferir un QR</button>
          <details className="past-tickets" open={expanded}>
            <summary>{n === 1 ? 'Ver el QR' : 'Ver los QR'}</summary>
            <ul className="invite-list">
              {spares.map((t, i) => (
                <li key={t.id}>
                  <span>QR {i + 1}</span>
                  <Link href={`/qr/${t.code}`} className="btn btn-secondary btn-sm" aria-label={`Ver QR ${i + 1}`}>Ver QR</Link>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={`Transferir QR ${i + 1}`} onClick={() => open(t.id)}>Transferir</button>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}

      {ticketId && (
        <RewardModal titleId="invitar-titulo" busy={pending} onClose={close}>
          {done ? (
            <>
              <RewardModalTitle key="listo" id="invitar-titulo">Listo, el QR es de {done.name}</RewardModalTitle>
              <p className="rw-dialog-text">
                {isTest ? 'Es una prueba: no le llega el mail.' : 'También le llega por mail.'} {done.code ? 'Mandáselo ahora:' : 'Mandáselo desde tus invitados.'}
              </p>
              {done.code && (
                <ShareInvitation urls={[`${origin}/qr/${done.code}`]} holderName={done.name} phone={null} eventName={eventName} when={when} />
              )}
            </>
          ) : step === 'confirmar' ? (
            <>
              <RewardModalTitle key="confirmar" id="invitar-titulo">¿Se lo transferís a {name.trim()}?</RewardModalTitle>
              <p className="rw-dialog-text invite-mail">{email.trim()}</p>
              <p className="rw-dialog-text">Si te equivocás, lo anulás y te vuelve.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="button" className="btn btn-primary btn-block" disabled={pending} onClick={send}>{pending ? 'Transfiriendo…' : 'Sí, transferir'}</button>
              <button type="button" className="btn btn-secondary btn-block" disabled={pending} onClick={() => { setError(null); setStep('datos') }}>Corregir</button>
            </>
          ) : (
            <form onSubmit={check} className="form-card" noValidate>
              <RewardModalTitle key="datos" id="invitar-titulo">¿Para quién es?</RewardModalTitle>
              <div className="field">
                <label htmlFor="inv-nombre">Nombre y apellido</label>
                <input id="inv-nombre" className="input" autoComplete="off" autoCapitalize="words" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="inv-mail">Email</label>
                <input id="inv-mail" type="email" inputMode="email" className="input" autoComplete="off" autoCapitalize="none" maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <button type="submit" className="btn btn-primary btn-block">Continuar</button>
            </form>
          )}
        </RewardModal>
      )}
    </section>
  )
}
