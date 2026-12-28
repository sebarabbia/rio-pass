'use client'

import { useId, useState } from 'react'
import { voidInvitation } from '@/actions/invitations'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { ShareInvitation } from '@/components/ShareInvitation'
import { firstName } from '@/lib/format'
import { whatsappLink } from '@/lib/share'
import { removeRrppAccess } from './actions'
import { DeliverQrs } from './DeliverQrs'
import type { Person, Qr } from './people'
import { StoryChecks } from './StoryChecks'

type Props = {
  person: Person
  event: { id: string; name: string }
  when: string
  origin: string
  defaultQuantity: number
  /** La columna de historias: no va cuando se ven solo cortesías. */
  showControl: boolean
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Una persona de la lista. «Ver QR» despliega los suyos, uno por renglón. */
export function PersonRow({ person, event, when, origin, defaultQuantity, showControl }: Props) {
  const [open, setOpen] = useState(false)
  const detail = useId()
  const { name, rrpp, qrs } = person
  const courtesies = qrs.filter((qr) => qr.type === 'cortesia')
  const shareable = courtesies.filter((qr) => !qr.used).map((qr) => `${origin}/qr/${qr.code}`)
  const sectors = [...new Set(courtesies.map((qr) => qr.sector).filter(Boolean))].join(', ')
  const by = person.issuers.map((i) => i.name).join(', ')
  const share = shareable.length > 0 && (
    <ShareInvitation urls={shareable} holderName={name} phone={person.phone} eventName={event.name} when={when} compact hideView />
  )
  const notify =
    rrpp?.enabled && person.phone
      ? whatsappLink(
          person.phone,
          rrpp.quota > 1
            ? `¡Hola ${firstName(name) || ''}! Ya tenés tus ${rrpp.quota} QR para ${event.name} (${when}). Entrá a ${origin}/rrpp/${event.id} para verlos o transferirlos.`
            : `¡Hola ${firstName(name) || ''}! Ya tenés tu QR para entrar a ${event.name} (${when}). Está en tu cuenta: ${origin}/cuenta`,
        )
      : null

  return (
    <>
      <tr className={open ? 'fe-open' : undefined}>
        <td className="fe-who">
          <span className="fe-strong">{name}</span>
          {person.phone && <span className="pn-cell-sub">{person.phone}</span>}
          {person.email && <span className="pn-cell-sub">{person.email}</span>}
        </td>
        <td className="fe-state">
          <span className={`pn-chip${rrpp ? ' is-dark' : ''}`}>{rrpp ? 'RRPP' : 'Cortesía'}</span>
          <span className="pn-cell-sub">{rrpp ? rrpp.manager || 'Sin organizador' : by}</span>
        </td>
        {showControl && (
          <td data-label={rrpp ? 'Control' : undefined} className={`is-tight fe-control${rrpp?.active ? '' : ' fe-none'}`}>
            {rrpp?.active && <StoryChecks rrppId={rrpp.id} name={name} />}
          </td>
        )}
        <td data-label="QR" className="is-num fe-meta">
          {qrs.length === 0 && !rrpp?.enabled ? (
            <span className="pn-muted">Sin QRs</span>
          ) : rrpp && (rrpp.enabled || rrpp.issued > 0) ? (
            <>
              {rrpp.enabled ? `${rrpp.issued} de ${rrpp.quota}` : rrpp.issued}
              <span className="pn-cell-sub">{count(rrpp.passed, 'transferido', 'transferidos')}</span>
              {courtesies.length > 0 && <span className="pn-cell-sub">+ {count(courtesies.length, 'cortesía', 'cortesías')}</span>}
            </>
          ) : (
            <>
              {courtesies.length}
              <span className="pn-cell-sub">{rrpp ? (courtesies.length === 1 ? 'cortesía' : 'cortesías') : sectors}</span>
            </>
          )}
        </td>
        <td data-label="Ya entraron" className="is-num fe-meta">{person.used}</td>
        <td className="fe-actions-cell">
          <div className="fe-row-actions">
            {qrs.length > 0 && (
              <button type="button" className="pn-btn is-ghost is-sm" aria-expanded={open} aria-controls={open ? detail : undefined} onClick={() => setOpen(!open)}>
                {open ? 'Ocultar' : 'Ver QR'}
              </button>
            )}
            {!rrpp && share}
            {notify && (
              <a href={notify} target="_blank" rel="noopener noreferrer" className="pn-btn is-ghost is-sm">Avisar</a>
            )}
            {rrpp?.active && (
              <DeliverQrs
                eventId={event.id}
                ids={[rrpp.id]}
                name={name}
                initial={rrpp.enabled ? Math.max(1, rrpp.quota) : defaultQuantity}
                delivered={rrpp.enabled}
                className="pn-btn is-secondary is-sm"
              >
                {rrpp.enabled ? 'Cantidad' : 'Entregar QRs'}
              </DeliverQrs>
            )}
          </div>
        </td>
      </tr>
      {open && qrs.length > 0 && (
        <tr id={detail} className="fe-detail-row">
          <td colSpan={showControl ? 6 : 5}>
            <ul className="fe-qrs" aria-label={`QR de ${name}`}>
              {qrs.map((qr) => (
                <QrLine key={qr.id} qr={qr} owner={name} eventId={event.id} origin={origin} mixed={Boolean(rrpp)} />
              ))}
            </ul>
            {rrpp && (share || rrpp.enabled) && (
              <div className="fe-qrs-foot">
                {share && (
                  <>
                    <span className="pn-muted pn-small">Mandar {shareable.length === 1 ? 'la cortesía' : 'las cortesías'}</span>
                    {share}
                  </>
                )}
                {rrpp.enabled && (
                  <ActionForm action={removeRrppAccess} success={`${name} se quedó sin QRs de RRPP`}>
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="id" value={rrpp.id} />
                    <ConfirmSubmit
                      message={`¿Quitarle los QRs de RRPP a ${name}? Se anulan los que no usó ni transfirió. Los que ya transfirió siguen valiendo (podés anularlos acá, de a uno).`}
                      className="pn-btn is-danger is-sm"
                    >
                      Quitarle los QRs de RRPP
                    </ConfirmSubmit>
                  </ActionForm>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

/** `mixed`: también tiene QR de RRPP, así que se aclara cuál es cortesía. */
function QrLine({ qr, owner, eventId, origin, mixed }: { qr: Qr; owner: string; eventId: string; origin: string; mixed: boolean }) {
  const guest = qr.type === 'invitado'
  const title = guest ? qr.name : qr.type === 'suyo' ? 'El suyo, para entrar' : qr.type === 'libre' ? 'Sin transferir' : mixed || !qr.sector ? 'Cortesía' : qr.sector
  const sub = guest ? qr.email : qr.sector
  const holder = guest ? qr.name : owner
  return (
    <li>
      <span className="fe-qr-name">
        {title}
        {sub && sub !== title && <span className="pn-cell-sub">{sub}</span>}
      </span>
      <span className={`pn-chip${qr.used ? '' : ' is-ok'}`}>{qr.used ? 'Usado' : 'Válido'}</span>
      <span className="fe-qr-actions">
        {!qr.used && (
          <a href={`${origin}/qr/${qr.code}`} target="_blank" rel="noopener noreferrer" className="pn-btn is-ghost is-sm">Abrir</a>
        )}
        {/* Los que el RRPP todavía tiene se sacan con «Cantidad». */}
        {!qr.used && (guest || qr.type === 'cortesia') && (
          <ActionForm action={voidInvitation} success={`QR de ${holder} anulado`}>
            <input type="hidden" name="ticketId" value={qr.id} />
            <input type="hidden" name="eventId" value={eventId} />
            <ConfirmSubmit message={`¿Anular este QR de ${holder}? Ya no va a poder entrar con él.`} className="pn-btn is-danger is-sm">
              Anular
            </ConfirmSubmit>
          </ActionForm>
        )}
      </span>
    </li>
  )
}
