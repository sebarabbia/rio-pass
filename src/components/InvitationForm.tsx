'use client'

import { useActionState, useEffect, useRef } from 'react'
import { issueInvitation, type InvitationFormState } from '@/actions/invitations'
import { GuestNameInput, type GuestSuggestion } from '@/components/GuestNameInput'
import { SubmitButton } from '@/components/SubmitButton'
import { courtesyNotice, defaultTicketType, MAX_INVITATIONS, whatsappLink } from '@/lib/share'

type Props = {
  eventId: string
  eventName: string
  when: string
  origin: string
  sectors: { id: string; name: string; late: string | null }[]
  /** A quiénes sugerir al escribir el nombre. Solo desde el panel: nadie más tiene que recibir los datos de otros. */
  people?: GuestSuggestion[]
  /** Busca entre los que no entraron en `people`. */
  search?: (text: string) => Promise<GuestSuggestion[]>
}

export function InvitationForm({ eventId, eventName, when, origin, sectors, people, search }: Props) {
  const [state, formAction] = useActionState<InvitationFormState, FormData>(issueInvitation, {})
  const successRef = useRef<HTMLDivElement>(null)

  // En el celular el aviso queda arriba del formulario: se lleva a la vista para
  // que el RRPP vea enseguida el botón de WhatsApp.
  useEffect(() => {
    if (!state.created) return
    successRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    successRef.current?.focus({ preventScroll: true })
  }, [state.created])

  const created = state.created

  return (
    <div className="stack">
      {created && (
        <div className="card success-card" role="status" ref={successRef} tabIndex={-1}>
          <p className="card-title">{created.count > 1 ? `${created.count} QR listos` : 'Invitación lista'} para {created.holderName}</p>
          <p className="muted">{created.count > 1 ? 'Le llegan' : 'Le llega'} por mail a {created.email}.</p>
          <div className="share-actions">
            <a
              href={whatsappLink(created.phone, courtesyNotice({ name: created.holderName, count: created.count, eventName, when, email: created.email, origin, late: sectors.find((s) => s.id === created.sectorId)?.late }))}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              Avisarle por WhatsApp
            </a>
          </div>
        </div>
      )}

      <form action={formAction} className="card form-card" noValidate>
        <input type="hidden" name="eventId" value={eventId} />
        <p className="card-title">Nueva invitación</p>
        <div className="field">
          <label htmlFor="inv-name">Nombre del invitado</label>
          {people?.length ? (
            <GuestNameInput id="inv-name" className="input" maxLength={80} defaultValue={state.fields?.name} people={people} search={search} />
          ) : (
            <input id="inv-name" name="name" className="input" autoComplete="off" autoCapitalize="words" maxLength={80} defaultValue={state.fields?.name} required />
          )}
        </div>
        <div className="field">
          <label htmlFor="inv-email">Email</label>
          <input id="inv-email" name="email" type="email" inputMode="email" className="input" autoComplete="off" autoCapitalize="none" maxLength={120} defaultValue={state.fields?.email} required />
        </div>
        <div className="field">
          <label htmlFor="inv-phone">
            Celular <span className="optional">(para avisarle por WhatsApp)</span>
          </label>
          <input id="inv-phone" name="phone" type="tel" inputMode="tel" className="input" placeholder="343 456 7890" maxLength={30} defaultValue={state.fields?.phone} />
        </div>
        {sectors.length > 0 && (
          <div className="field">
            <label htmlFor="inv-sector">Ticket</label>
            {/* La key lo vuelve a montar: React no cambia el defaultValue de un select ya puesto, y después de un
                error volvía solo al primer sector. */}
            <select
              key={state.fields?.sectorId ?? 'inicial'}
              id="inv-sector"
              name="sectorId"
              className="input"
              defaultValue={state.fields?.sectorId || defaultTicketType(sectors)?.id}
            >
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="inv-quantity">Cantidad de QR</label>
          <input
            id="inv-quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            className="input"
            min={1}
            max={MAX_INVITATIONS}
            step={1}
            defaultValue={state.fields?.quantity ?? '1'}
            required
          />
        </div>
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        {/* Con una recién hecha, lo que toca es avisarle: el botón lleno es el de WhatsApp. */}
        <SubmitButton className={`btn ${created ? 'btn-secondary' : 'btn-primary'} btn-block`} pendingText="Generando…">Generar invitación</SubmitButton>
      </form>
    </div>
  )
}
