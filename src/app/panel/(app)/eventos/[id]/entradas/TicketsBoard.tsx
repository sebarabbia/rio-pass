'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from '@/components/Toast'
import { formatMoney } from '@/lib/format'
import { friendPrice, serviceFee } from '@/lib/sales-shared'
import { isNextControlFlow } from '../../../../_components/next-flow'
import { moveTicket, removeTicket, saveFee, savePrice, setPaused } from './actions'
import { InlineNumber } from './InlineNumber'
import { savedToast, TicketForm } from './TicketForm'
import { formatPercent, parsePrice, priceInput, type TicketView } from './ticket-math'

type Props = {
  eventId: string
  /** Para que las preguntas digan de qué fecha se habla. */
  eventName: string
  tickets: TicketView[]
  shortcuts: string[]
  feePercent: number
}

const NEW = 'nuevo'

/** La lista de tickets de la fecha: precio a mano, edición de a uno y alta. */
export function TicketsBoard({ eventId, eventName, tickets, shortcuts, feePercent }: Props) {
  const [open, setOpen] = useState<string | null>(tickets.length === 0 ? NEW : null)
  const [pending, startTransition] = useTransition()
  const dirty = useRef(false)
  const board = useRef<HTMLDivElement>(null)
  const lastOpen = useRef<string | null>(null)

  // Al cerrar una edición, el foco vuelve al botón que la abrió.
  useEffect(() => {
    if (open === null && lastOpen.current) {
      const opener = (id: string) => board.current?.querySelector<HTMLElement>(`[data-opens="${id}"]`)
      ;(opener(lastOpen.current) ?? opener(NEW))?.focus() // si se quitó, su botón ya no está
    }
    lastOpen.current = open
  }, [open])

  function show(next: string | null) {
    if (dirty.current && !confirm('¿Descartar lo que cambiaste?')) return
    dirty.current = false
    setOpen(next)
  }

  function saved(name: string, live: boolean) {
    dirty.current = false
    setOpen(null)
    savedToast(name, live)
  }

  /** Corre una acción de un toque y avisa cómo salió. */
  function run<T extends { error?: string } | void>(action: () => Promise<T>, done: (result: T) => string, after?: () => void) {
    if (pending) return
    startTransition(async () => {
      try {
        const result = await action()
        if (result && result.error) return toast(result.error, 'error')
        toast(done(result))
        startTransition(() => after?.())
      } catch (err) {
        if (isNextControlFlow(err)) throw err
        toast('No se pudo guardar. Revisá tu conexión y probá de nuevo.', 'error')
      }
    })
  }

  function remove(t: TicketView) {
    if (!confirm(`¿Quitar ${t.name} de ${eventName}? Deja de venderse. Los QR ya entregados siguen valiendo.`)) return
    run(
      () => removeTicket(eventId, t.id),
      (result) => (result.error === undefined && result.deleted ? `${t.name} borrado` : `${t.name} quitado de la venta`),
      () => {
        dirty.current = false
        setOpen(null)
      },
    )
  }

  const form = { eventId, onDirty: () => void (dirty.current = true), onClose: () => show(null), onSaved: saved }

  return (
    <div ref={board} className="tt-board">
      <div className="tt-head">
        <h2 id="h-tickets" className="fe-section-title">
          Tickets
        </h2>
        {open !== NEW && (
          <button type="button" className="pn-btn tt-add" data-opens={NEW} onClick={() => show(NEW)}>
            Agregar ticket
          </button>
        )}
      </div>

      {open === NEW && (
        <section className="pn-panel" aria-label="Ticket nuevo">
          <TicketForm {...form} shortcuts={shortcuts} />
        </section>
      )}

      <ol className="tt-list" aria-labelledby="h-tickets">
        {tickets.map((t, index) => {
          const editing = open === t.id
          return (
            <li key={t.id} className="pn-panel tt-card" data-ticket={t.name}>
              <div className="tt-card-head">
                <div className="tt-title">
                  <h3 className="tt-name">{t.name}</h3>
                  <span className={`pn-chip ${t.state.tone}`}>{t.state.label}</span>
                  {t.state.note && <span className="pn-muted pn-small">{t.state.note}</span>}
                </div>
                {tickets.length > 1 && (
                  <div className="tt-order">
                    {(['up', 'down'] as const).map((direction) => {
                      const edge = direction === 'up' ? index === 0 : index === tickets.length - 1
                      return (
                        // aria-disabled (y no disabled) para no perder el foco al llegar a la punta.
                        <button
                          key={direction}
                          type="button"
                          aria-disabled={edge || pending}
                          aria-label={`${direction === 'up' ? 'Subir' : 'Bajar'} ${t.name}`}
                          onClick={() => !edge && run(() => moveTicket(eventId, t.id, direction), () => 'Orden guardado')}
                        >
                          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                            <path d={direction === 'up' ? 'M3.5 10 8 5.5 12.5 10' : 'M3.5 6 8 10.5 12.5 6'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {editing ? (
                <TicketForm
                  {...form}
                  ticket={t}
                  extra={
                    tickets.length > 1 && (
                      <button type="button" className="pn-btn is-ghost tt-remove" disabled={pending} onClick={() => remove(t)}>
                        Quitar<span className="fe-sr"> {t.name}</span>
                      </button>
                    )
                  }
                />
              ) : (
                <>
                  <InlineNumber
                    className="tt-price"
                    label={`Precio de ${t.name}`}
                    display={t.price > 0 ? formatMoney(t.price) : 'Poner precio'}
                    initial={priceInput(t.price)}
                    prefix="$"
                    placeholder="15.000"
                    hint={(typed) => <Fee price={parsePrice(typed)} percent={feePercent} />}
                    // El estado sale de la base: si después se pausa, deja de decirlo.
                    savedText={t.state.tone === 'is-ok' ? 'Ya se ve en la web' : 'Guardado'}
                    save={(typed) => savePrice(eventId, t.id, typed)}
                  />
                  {t.friendPercent !== null && t.price > 0 && (
                    <p className="pn-num">
                      Ticket amigo <strong>{formatMoney(friendPrice(t.price, t.friendPercent))}</strong>
                    </p>
                  )}
                  <Sold ticket={t} />
                  <div className="tt-actions">
                    <button type="button" className="pn-btn is-secondary" data-opens={t.id} onClick={() => show(t.id)}>
                      Editar<span className="fe-sr"> {t.name}</span>
                    </button>
                    {(t.price > 0 || t.paused) && (
                      <button
                        type="button"
                        className="pn-btn is-ghost"
                        aria-disabled={pending}
                        onClick={() =>
                          run(
                            () => setPaused(eventId, t.id, !t.paused),
                            (result) => (!t.paused ? `${t.name} pausado` : result.error === undefined && result.live ? `${t.name} ya está en la web` : `${t.name} reanudado`),
                          )
                        }
                      >
                        {t.paused ? 'Reanudar' : 'Pausar'}
                        <span className="fe-sr"> {t.name}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ol>

      <div className="tt-fee-row">
        <span>Cargo por servicio</span>
        <InlineNumber
          className="is-fee"
          label="Cargo por servicio, en porcentaje"
          display={`${formatPercent(feePercent)} %`}
          initial={formatPercent(feePercent)}
          suffix="%"
          savedText="Guardado"
          save={(typed) => saveFee(eventId, typed)}
        />
      </div>
    </div>
  )
}

/** "+ $ 750": lo que se suma al precio. Mientras se escribe, va siguiendo al número. */
function Fee({ price, percent }: { price: number; percent: number }) {
  const fee = price > 0 ? serviceFee(price, percent) : 0
  if (fee === 0) return null
  return (
    <span className="tt-fee pn-num">
      + {formatMoney(fee)} <span className="fe-sr">de cargo por servicio</span>
    </span>
  )
}

/** Vendidos / cantidad, con la barra. */
function Sold({ ticket: { price, quantity, sold, reserved, friends } }: { ticket: TicketView }) {
  if (!(price > 0) && sold === 0 && reserved === 0 && quantity === null) return null
  const pct = (n: number) => (quantity ? Math.min(100, (n / quantity) * 100) : 0)
  return (
    <div className="fe-meter-wrap">
      {quantity !== null && quantity > 0 && (
        <div className="fe-meter" aria-hidden="true">
          <span className="is-sold" style={{ width: `${pct(sold)}%` }} />
          <span className="is-reserved" style={{ width: `${Math.min(pct(reserved), 100 - pct(sold))}%` }} />
        </div>
      )}
      <p className="pn-num">
        <strong>{quantity === null ? sold : `${sold} / ${quantity}`}</strong> {quantity === null && sold === 1 ? 'vendido' : 'vendidos'}
        <span className="pn-muted">
          {friends > 0 && ` · ${friends} amigo`}
          {reserved > 0 && ` · ${reserved} ${reserved === 1 ? 'reservado' : 'reservados'}`}
        </span>
      </p>
    </div>
  )
}
