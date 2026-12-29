import { formatTime } from '@/lib/format'

export type Guest = {
  id: string
  /** null: entró con uno que el RRPP mostró sin transferir. */
  name: string | null
  email: string | null
  status: 'valido' | 'usado' | 'anulado'
  usedAt: string | null
}

type Props = { guests: Guest[]; /** La fecha ya pasó. */ past?: boolean }

/** Los invitados de un RRPP: quién entró y a qué hora. El QR transferido es del invitado: acá no se ve ni se anula. */
export function GuestList({ guests, past = false }: Props) {
  const active = guests.filter((g) => g.status !== 'anulado')
  const voided = guests.filter((g) => g.status === 'anulado')
  const inside = active.filter((g) => g.status === 'usado').length

  return (
    <section className="section-block" aria-labelledby="invitados">
      <h2 id="invitados" className="block-title">
        Tus invitados{active.length > 0 && ` (${active.length})`}{inside > 0 && ` · ${inside === 1 ? 'Entró 1' : `Entraron ${inside}`}`}
      </h2>
      <ul className="list">
        {active.map((g) => (
          <li key={g.id} className="card guest">
            <div className="guest-head">
              <div className="guest-info">
                <span className="card-title">{g.name ?? 'Sin nombre'}</span>
                {g.status !== 'usado' && g.email && <p className="muted small">{g.email}</p>}
              </div>
              {g.status === 'usado' ? (
                <span className="pill pill-ok">Entró{g.usedAt ? ` ${formatTime(g.usedAt)} h` : ''}</span>
              ) : past ? (
                <span className="pill pill-muted">No entró</span>
              ) : (
                <span className="pill pill-muted">Transferido</span>
              )}
            </div>
          </li>
        ))}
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
