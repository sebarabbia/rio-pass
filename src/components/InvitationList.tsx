import { voidInvitation } from '@/actions/invitations'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { Dots } from '@/components/Dots'
import { ShareInvitation } from '@/components/ShareInvitation'
import { TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'

export type InvitationRow = {
  id: string
  code: string
  holder_name: string | null
  holder_email: string | null
  holder_phone: string | null
  status: 'valido' | 'usado' | 'anulado'
  sector: string | null
  issuer?: string | null
  kind?: TicketKind
}

const STATUS = {
  valido: { label: 'Válido', pill: 'pill-ok' },
  usado: { label: 'Usado', pill: 'pill-muted' },
  anulado: { label: 'Anulado', pill: 'pill-bad' },
} as const

type Props = {
  rows: InvitationRow[]
  eventId: string
  eventName: string
  when: string
  origin: string
  showIssuer?: boolean
  /** Qué más pasa al anular uno. */
  voidNote?: string
}

export function InvitationList({ rows, eventId, eventName, when, origin, showIssuer, voidNote }: Props) {
  if (rows.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">Todavía no hay invitaciones</p>
        <p>Las que generes van a aparecer acá para reenviarlas o anularlas.</p>
      </div>
    )
  }

  // Las anuladas no se mezclan con las que siguen sirviendo.
  const active = rows.filter((row) => row.status !== 'anulado')
  const voided = rows.filter((row) => row.status === 'anulado')
  const props = { eventId, eventName, when, origin, showIssuer, voidNote }
  return (
    <>
      {active.length > 0 && <Rows rows={active} {...props} />}
      {voided.length > 0 && (
        <details className="past-tickets">
          <summary>Anuladas ({voided.length})</summary>
          <Rows rows={voided} {...props} />
        </details>
      )}
    </>
  )
}

function Rows({ rows, eventId, eventName, when, origin, showIssuer, voidNote }: Props) {
  return (
    <ul className="list">
      {rows.map((row) => {
        const name = row.holder_name ?? 'Invitado'
        return (
          <li key={row.id} className={`card invitation${row.status === 'anulado' ? ' is-void' : ''}`}>
            <div className="row">
              <div className="invitation-info">
                <p className="card-title">{name}</p>
                <p className="muted small">
                  <Dots
                    items={[
                    row.kind === 'rrpp' ? 'QR propio de RRPP' : row.kind === 'premio' ? TICKET_KIND_LABEL.premio : null,
                    row.sector,
                    row.holder_phone,
                    row.holder_email,
                    showIssuer && row.issuer && row.kind !== 'rrpp' && row.kind !== 'premio' ? `por ${row.issuer}` : null,
                    ]}
                  />
                </p>
              </div>
              <span className={`pill ${STATUS[row.status].pill}`}>{STATUS[row.status].label}</span>
            </div>
            {row.status === 'valido' && (
              <div className="invitation-actions">
                <ShareInvitation
                  urls={[`${origin}/qr/${row.code}`]}
                  holderName={name}
                  phone={row.holder_phone}
                  eventName={eventName}
                  when={when}
                  compact
                />
                <ActionForm action={voidInvitation} success={`QR de ${name} anulado`}>
                  <input type="hidden" name="ticketId" value={row.id} />
                  <input type="hidden" name="eventId" value={eventId} />
                  <ConfirmSubmit message={`¿Anular el QR de ${name}? Ya no va a poder entrar con él.${voidNote ? ` ${voidNote}` : ''}`} className="btn btn-danger btn-sm">
                    Anular
                  </ConfirmSubmit>
                </ActionForm>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
