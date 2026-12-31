'use client'

import { useId, useState } from 'react'
import { voidInvitation } from '@/actions/invitations'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { firstName } from '@/lib/format'
import { whatsappLink } from '@/lib/share'
import { removeRrppAccess } from './actions'
import { DeliverQrs } from './DeliverQrs'
import type { Rrpp, RrppQr } from './people'
import { StoryChecks } from './StoryChecks'

type Props = {
  rrpp: Rrpp
  event: { id: string; name: string }
  when: string
  origin: string
  defaultQuantity: number
}

/** Un RRPP de la lista. «Detalle» despliega a quién le dio cada QR, sin mostrar los QR. */
export function RrppRow({ rrpp, event, when, origin, defaultQuantity }: Props) {
  const [open, setOpen] = useState(false)
  const detail = useId()
  const { name, enabled, quota, qrs } = rrpp
  const notify =
    enabled && rrpp.phone
      ? whatsappLink(
          rrpp.phone,
          quota > 1
            ? `¡Hola ${firstName(name) || ''}! Ya tenés tus ${quota} QR para ${event.name} (${when}). Entrá a ${origin}/rrpp/${event.id} para verlos o transferirlos.`
            : `¡Hola ${firstName(name) || ''}! Ya tenés tu QR para entrar a ${event.name} (${when}). Está en tu cuenta: ${origin}/cuenta`,
        )
      : null

  return (
    <>
      <tr className={open ? 'fe-open' : undefined}>
        <td className="fe-who">
          <span className="fe-strong">{name}</span>
          {rrpp.phone && <span className="pn-cell-sub">{rrpp.phone}</span>}
          {rrpp.email && <span className="pn-cell-sub">{rrpp.email}</span>}
        </td>
        <td className="fe-meta">{rrpp.manager || <span className="pn-muted">Sin organizador</span>}</td>
        <td data-label="Control" className="is-tight fe-control">
          <StoryChecks rrppId={rrpp.id} name={name} />
        </td>
        <td data-label="QR" className="is-num fe-meta">
          {enabled || rrpp.issued > 0 ? (
            <>
              {enabled ? `${rrpp.issued} de ${quota}` : rrpp.issued}
              <span className="pn-cell-sub">
                {rrpp.passed} {rrpp.passed === 1 ? 'transferido' : 'transferidos'}
              </span>
            </>
          ) : (
            <span className="pn-muted">Sin QRs</span>
          )}
        </td>
        <td data-label="Ya entraron" className="is-num fe-meta">{rrpp.used}</td>
        <td className="fe-actions-cell">
          <div className="fe-row-actions">
            {qrs.length > 0 && (
              <button type="button" className="pn-btn is-ghost is-sm" aria-expanded={open} aria-controls={open ? detail : undefined} onClick={() => setOpen(!open)}>
                {open ? 'Ocultar' : 'Detalle'}
              </button>
            )}
            {notify && (
              <a href={notify} target="_blank" rel="noopener noreferrer" className="pn-btn is-ghost is-sm">Avisar</a>
            )}
            <DeliverQrs
              eventId={event.id}
              rrppId={rrpp.id}
              name={name}
              initial={enabled ? Math.max(1, quota) : defaultQuantity}
              delivered={enabled}
              className="pn-btn is-secondary is-sm"
            >
              {enabled ? 'Cantidad' : 'Entregar QRs'}
            </DeliverQrs>
          </div>
        </td>
      </tr>
      {open && qrs.length > 0 && (
        <tr id={detail} className="fe-detail-row">
          <td colSpan={6}>
            <ul className="fe-qrs" aria-label={`QR de ${name}`}>
              {qrs.map((qr) => (
                <QrLine key={qr.id} qr={qr} eventId={event.id} />
              ))}
            </ul>
            {enabled && (
              <div className="fe-qrs-foot">
                <ActionForm action={removeRrppAccess} success={`${name} se quedó sin QRs para invitar`}>
                  <input type="hidden" name="eventId" value={event.id} />
                  <input type="hidden" name="id" value={rrpp.id} />
                  <ConfirmSubmit
                    message={`¿Quitarle los QRs a ${name}? Se anulan los que no usó ni transfirió. El suyo para entrar no cambia. Los que ya transfirió siguen valiendo (podés anularlos acá, de a uno).`}
                    className="pn-btn is-danger is-sm"
                  >
                    Quitarle los QRs
                  </ConfirmSubmit>
                </ActionForm>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

function QrLine({ qr, eventId }: { qr: RrppQr; eventId: string }) {
  const guest = qr.type === 'invitado'
  return (
    <li>
      <span className="fe-qr-name">
        {guest ? qr.name : qr.type === 'suyo' ? 'El suyo, para entrar' : 'Sin transferir'}
        {guest && qr.email && <span className="pn-cell-sub">{qr.email}</span>}
      </span>
      <span className={`pn-chip${qr.used ? '' : ' is-ok'}`}>{qr.used ? 'Usado' : 'Válido'}</span>
      {/* Los que el RRPP todavía tiene se sacan con «Cantidad». */}
      <span className="fe-qr-actions">
        {guest && !qr.used && (
          <ActionForm action={voidInvitation} success={`QR de ${qr.name} anulado`}>
            <input type="hidden" name="ticketId" value={qr.id} />
            <input type="hidden" name="eventId" value={eventId} />
            <ConfirmSubmit message={`¿Anular el QR de ${qr.name}? Ya no va a poder entrar con él.`} className="pn-btn is-danger is-sm">
              Anular
            </ConfirmSubmit>
          </ActionForm>
        )}
      </span>
    </li>
  )
}
