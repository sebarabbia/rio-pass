import { voidInvitation } from '@/actions/invitations'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { ShareInvitation } from '@/components/ShareInvitation'
import { formatTime } from '@/lib/format'

export type Guest = {
  id: string
  code: string
  /** null: entró con uno que el RRPP mostró sin transferir. */
  name: string | null
  email: string | null
  phone: string | null
  status: 'valido' | 'usado' | 'anulado'
  usedAt: string | null
}

type Props = { guests: Guest[]; eventId: string; eventName: string; when: string; origin: string; /** La fecha ya pasó: no se reenvía ni se anula. */ past?: boolean; /** Al anular, el QR le vuelve al RRPP. */ returns?: boolean }

/** Los invitados de un RRPP: quién entró y a qué hora. Al tocar uno que falta, se reenvía o se anula. */
export function GuestList({ guests, eventId, eventName, when, origin, past = false, returns = true }: Props) {
  const active = guests.filter((g) => g.status !== 'anulado')
  const voided = guests.filter((g) => g.status === 'anulado')
  const inside = active.filter((g) => g.status === 'usado').length

  return (
    <section className="section-block" aria-labelledby="invitados">
      <h2 id="invitados" className="block-title">
        Tus invitados{active.length > 0 && ` (${active.length})`}{inside > 0 && ` · ${inside === 1 ? 'Entró 1' : `Entraron ${inside}`}`}
      </h2>
      <ul className="list">
        {active.map((g) => {
          const name = g.name ?? 'Sin nombre'
          return g.status === 'usado' ? (
            <li key={g.id} className="card guest">
              <div className="guest-head">
                <span className="card-title">{name}</span>
                <span className="pill pill-ok">Entró{g.usedAt ? ` ${formatTime(g.usedAt)} h` : ''}</span>
              </div>
            </li>
          ) : past ? (
            <li key={g.id} className="card guest">
              <div className="guest-head">
                <span className="card-title">{name}</span>
                <span className="pill pill-muted">No entró</span>
              </div>
            </li>
          ) : (
            <li key={g.id} className="card guest">
              <details>
                <summary className="guest-head">
                  <span className="card-title">{name}</span>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </summary>
                <div className="guest-body">
                  {g.email && <p className="muted small">{g.email}</p>}
                  <ShareInvitation urls={[`${origin}/qr/${g.code}`]} holderName={name} phone={g.phone} eventName={eventName} when={when} compact />
                  <ActionForm action={voidInvitation} success={`QR de ${name} anulado`}>
                    <input type="hidden" name="ticketId" value={g.id} />
                    <input type="hidden" name="eventId" value={eventId} />
                    <ConfirmSubmit message={`¿Anular el QR de ${name}? Ya no va a poder entrar: le avisamos por mail.${returns ? ' El QR vuelve a vos.' : ''}`} className="btn btn-danger btn-sm">
                      Anular
                    </ConfirmSubmit>
                  </ActionForm>
                </div>
              </details>
            </li>
          )
        })}
      </ul>
      {voided.length > 0 && (
        <details className="past-tickets">
          <summary>Anulados ({voided.length})</summary>
          <ul className="list">
            {voided.map((g) => (
              <li key={g.id} className="card guest is-void">
                <p className="card-title">{g.name ?? 'Sin nombre'}</p>
                {g.email && <p className="muted small">{g.email}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
