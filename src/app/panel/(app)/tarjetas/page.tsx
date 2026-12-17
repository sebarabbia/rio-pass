import type { Metadata } from 'next'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { formatShortDay, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { assignCard, deleteCard, setCardStatus } from './actions'
import { CardForm } from './CardForm'

export const metadata: Metadata = { title: 'Tarjetas NFC' }

// Sección oculta (no está en el menú): por ahora las tarjetas no se usan, pero las
// cargadas siguen entrando en la puerta y se pueden administrar desde acá.
export default function CardsPage() {
  return (
    <Suspense fallback={<PanelLoading label="Cargando tarjetas…" />}>
      <Cards />
    </Suspense>
  )
}

async function Cards() {
  await requireStaff('/panel/tarjetas')

  const supabase = await createClient()
  const { data: cards, error } = await supabase
    .from('nfc_cards')
    .select('id, uid, label, status, user_id, last_tap_at, owner:profiles!nfc_cards_user_id_fkey(full_name, email)')
    .order('created_at', { ascending: false })

  return (
    <>
      <header className="pn-head">
        <div className="pn-stack gn-head-text">
          <h1 className="pn-title">Tarjetas NFC</h1>
          <p className="pn-sub">
            Cada tarjeta se reconoce por su número de serie. Asignala a la cuenta de quien la compró (cliente o RRPP) y en la
            puerta entra con solo apoyarla, una vez por noche. Si se pierde, bloqueala.
          </p>
        </div>
      </header>

      <p className="pn-notice is-info">
        Esta sección no aparece en el menú porque por ahora no se usan tarjetas. Las que ya están cargadas siguen
        funcionando en la puerta.
      </p>

      <div className="gn-narrow">
        <CardForm />
      </div>

      {error && (
        <p className="pn-error" role="alert">
          No se pudieron cargar las tarjetas: {error.message}
        </p>
      )}

      <section className="pn-panel is-flush" aria-labelledby="h-cards">
        <div className="pn-panel-head">
          <h2 id="h-cards" className="pn-panel-title">
            Tarjetas cargadas
          </h2>
          {cards && cards.length > 0 && <p className="pn-panel-note">{cards.length}</p>}
        </div>
        {!cards?.length ? (
          !error && (
            <div className="pn-empty">
              <p>Todavía no hay tarjetas: cargá la primera con el formulario de arriba.</p>
            </div>
          )
        ) : (
          <div className="pn-table-wrap">
            <table className="pn-table is-stack gn-cards">
              <thead>
                <tr>
                  <th scope="col">Tarjeta</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Asignada a</th>
                  <th scope="col">Último uso</th>
                  <th scope="col" className="is-tight">
                    <span className="gn-sr">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cards.map((card) => {
                  const active = card.status === 'activa'
                  const ownerName = card.owner?.full_name || card.owner?.email
                  return (
                    <tr key={card.id}>
                      <td>
                        <span className="gn-name pn-num gn-break">{card.uid}</span>
                        {card.label && <span className="pn-cell-sub">{card.label}</span>}
                      </td>
                      <td data-label="Estado">
                        <span className={`pn-chip ${active ? 'is-ok' : 'is-bad'}`}>{active ? 'Activa' : 'Bloqueada'}</span>
                      </td>
                      <td data-label="Asignada a">
                        <span className="gn-owner">{ownerName ?? <span className="pn-muted">Sin asignar</span>}</span>
                        <ActionForm action={assignCard} success="Asignación guardada" className="gn-inline-form">
                          <input type="hidden" name="cardId" value={card.id} />
                          <input
                            name="email"
                            type="email"
                            inputMode="email"
                            defaultValue={card.owner?.email ?? ''}
                            placeholder="Email (vacío = sin asignar)"
                            autoComplete="off"
                            autoCapitalize="none"
                            aria-label={`Asignar la tarjeta ${card.uid} a (email)`}
                          />
                          <button type="submit" className="pn-btn is-secondary is-sm">
                            Asignar
                          </button>
                        </ActionForm>
                      </td>
                      <td className="gn-nowrap" data-label="Último uso">
                        {card.last_tap_at ? (
                          <time dateTime={card.last_tap_at}>
                            {formatShortDay(card.last_tap_at)}, {formatTime(card.last_tap_at)}
                          </time>
                        ) : (
                          <span className="pn-muted">Nunca</span>
                        )}
                      </td>
                      <td className="is-tight">
                        <div className="gn-row-actions">
                          <ActionForm action={setCardStatus} success={active ? 'Tarjeta bloqueada' : 'Tarjeta desbloqueada'}>
                            <input type="hidden" name="cardId" value={card.id} />
                            <input type="hidden" name="status" value={active ? 'bloqueada' : 'activa'} />
                            <button type="submit" className="pn-btn is-secondary is-sm">
                              {active ? 'Bloquear' : 'Desbloquear'}
                            </button>
                          </ActionForm>
                          <ActionForm action={deleteCard} success="Tarjeta eliminada">
                            <input type="hidden" name="cardId" value={card.id} />
                            <ConfirmSubmit message={`¿Eliminar la tarjeta ${card.uid}?`} className="pn-btn is-danger is-sm">
                              Eliminar
                            </ConfirmSubmit>
                          </ActionForm>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
