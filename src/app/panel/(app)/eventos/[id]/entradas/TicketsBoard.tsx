'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from '@/components/Toast'
import { formatMoney } from '@/lib/format'
import { friendPrice, serviceFee } from '@/lib/sales-shared'
import { isNextControlFlow } from '../../../../_components/next-flow'
import { moveTicket, removeTicket, resetFriendLink, saveFee, savePrice, setPaused } from './actions'
import { InlineNumber } from './InlineNumber'
import { savedToast, TicketForm } from './TicketForm'
import { formatHour, formatPercent, parsePercent, parsePrice, priceInput, type TicketView } from './ticket-math'

type Props = {
  eventId: string
  /** Para que las preguntas digan de qué fecha se habla. */
  eventName: string
  tickets: TicketView[]
  shortcuts: string[]
  feePercent: number
}

const NEW = 'nuevo'
const TIMEOUT_MS = 12_000

/** Si la conexión quedó colgada, se corta la espera (el pedido puede llegar igual). */
function answered<T>(action: Promise<T>) {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Sin respuesta')), TIMEOUT_MS)
  })
  return Promise.race([action, late]).finally(() => clearTimeout(timer))
}

/** La lista de tickets de la fecha: precio a mano, edición de a uno y alta. */
export function TicketsBoard({ eventId, eventName, tickets, shortcuts, feePercent }: Props) {
  const [open, setOpen] = useState<string | null>(tickets.some((t) => t.kind === 'venta') ? null : NEW)
  /** El botón que está trabajando («pausar:<id>»): de a uno por vez. */
  const [busy, setBusy] = useState<string | null>(null)
  const pending = busy !== null
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [draftPrice, setDraftPrice] = useState<string>()
  const drafts = useRef(new Map<string, string>())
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
    // Un precio a medio escribir en la lista sigue en el formulario de ese ticket.
    const draft = next === null ? undefined : drafts.current.get(next)
    if (next !== null) drafts.current.delete(next)
    dirty.current = draft !== undefined
    setDraftPrice(draft)
    setOpen(next)
  }

  function saved(name: string, live: boolean) {
    dirty.current = false
    setOpen(null)
    savedToast(name, live)
  }

  /** Corre una acción de un toque y avisa cómo salió. */
  async function run<T extends { error?: string } | void>(button: string, action: () => Promise<T>, done: (result: T) => string, after?: () => void) {
    if (pending) return
    setBusy(button)
    try {
      const result = await answered(action())
      if (result && result.error) toast(result.error, 'error')
      else toast(done(result))
      // Junto con la lista ya actualizada: el botón pasa de «Pausando…» a «Reanudar», sin parpadeo.
      startTransition(() => {
        setBusy(null)
        if (!result?.error) after?.()
      })
    } catch (err) {
      setBusy(null)
      if (isNextControlFlow(err)) {
        return startTransition(() => {
          throw err // en la transición, para que lo atienda Next
        })
      }
      toast('No se pudo guardar. Revisá tu conexión y probá de nuevo.', 'error')
      router.refresh() // pudo haber llegado igual
    }
  }

  // Al volver a la pestaña se actualiza: el link pudo cambiar desde otro lado, y se copiaría uno que ya no anda.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && router.refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [router])

  function remove(t: TicketView) {
    if (!confirm(`¿Quitar ${t.name} de ${eventName}? ${t.kind === 'venta' ? 'Deja de venderse' : 'No se entrega más'}. Los QR ya entregados siguen valiendo.`)) return
    run(
      `quitar:${t.id}`,
      () => removeTicket(eventId, t.id),
      (result) => (result.error === undefined && result.deleted ? `${t.name} borrado` : `${t.name} quitado`),
      () => {
        dirty.current = false
        setOpen(null)
      },
    )
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      toast('Link copiado')
    } catch {
      window.prompt('Copiá el link:', link)
    }
  }

  function changeLink(t: TicketView) {
    if (pending) return // antes de preguntar: si no, diría que sí y no cambiaría nada
    if (!confirm(`¿Cambiar el link de ticket amigo de ${t.name}? El anterior deja de andar.`)) return
    run(`link:${t.id}`, () => resetFriendLink(eventId, t.id), () => 'Link nuevo: copialo de nuevo')
  }

  const form = { eventId, onDirty: () => void (dirty.current = true), onClose: () => show(null), onSaved: saved }

  const groups = (
    [
      { kind: 'venta', title: 'Venta' },
      { kind: 'cortesia', title: 'Cortesías' },
    ] as const
  ).map((g) => ({ ...g, list: tickets.filter((t) => t.kind === g.kind) }))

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

      {groups.map(({ kind, title, list }) => (
      <section key={kind} className="tt-group" aria-labelledby={`h-${kind}`}>
      <h3 id={`h-${kind}`} className="tt-group-title">{title}</h3>
      <ol className="tt-list" aria-labelledby={`h-${kind}`}>
        {kind === 'cortesia' && (
          <li className="pn-panel tt-card is-rrpp">
            <div className="tt-title">
              <h4 className="tt-name">RRPP</h4>
              <span className="pn-chip">Toda la noche</span>
            </div>
            <p className="pn-muted pn-small">Un solo QR para toda la temporada. Se les habilita solo.</p>
          </li>
        )}
        {list.map((t, index) => {
          const editing = open === t.id
          return (
            <li key={t.id} className="pn-panel tt-card" data-ticket={t.name}>
              <div className="tt-card-head">
                <div className="tt-title">
                  <h4 className="tt-name">{t.name}</h4>
                  <span className={`pn-chip ${t.state.tone}`}>{t.state.label}</span>
                  {t.state.note && <span className="pn-muted pn-small">{t.state.note}</span>}
                </div>
                {list.length > 1 && (
                  <div className="tt-order">
                    {(['up', 'down'] as const).map((direction) => {
                      const edge = direction === 'up' ? index === 0 : index === list.length - 1
                      const button = `${direction}:${t.id}`
                      return (
                        // aria-disabled (y no disabled) para no perder el foco al llegar a la punta.
                        <button
                          key={direction}
                          type="button"
                          aria-disabled={edge || pending}
                          aria-busy={busy === button}
                          aria-label={`${direction === 'up' ? 'Subir' : 'Bajar'} ${t.name}`}
                          onClick={() => !edge && run(button, () => moveTicket(eventId, t.id, direction), () => 'Orden guardado')}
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
                  draftPrice={draftPrice}
                  extra={
                    (kind === 'venta' || list.length > 1) && (
                      <button type="button" className="pn-btn is-ghost tt-remove" disabled={pending} aria-busy={busy === `quitar:${t.id}`} onClick={() => remove(t)}>
                        {busy === `quitar:${t.id}` ? 'Quitando…' : 'Quitar'}
                        <span className="fe-sr"> {t.name}</span>
                      </button>
                    )
                  }
                />
              ) : (
                <>
                  {t.kind === 'cortesia' ? <Courtesy ticket={t} /> : <InlineNumber
                    className="tt-price"
                    label={`Precio de ${t.name}`}
                    display={t.price > 0 ? formatMoney(t.price) : 'Poner precio'}
                    initial={priceInput(t.price)}
                    prefix="$"
                    placeholder="15.000"
                    hint={(typed) => <Fee price={parsePrice(typed)} percent={feePercent} />}
                    // El estado sale de la base: si después se pausa, deja de decirlo.
                    savedText={t.state.tone === 'is-ok' ? 'Ya se ve en la web' : 'Guardado'}
                    save={async (typed, seen) => {
                      const result = await savePrice(eventId, t.id, typed, parsePrice(seen))
                      return 'now' in result && result.now.price !== undefined ? { error: result.error, now: priceInput(result.now.price) } : { error: result.error }
                    }}
                    onDraft={(typed) => void (typed === null ? drafts.current.delete(t.id) : drafts.current.set(t.id, typed))}
                  />}
                  {t.kind === 'venta' && t.validUntil && <Late ticket={t} />}
                  {t.friendPercent !== null && t.friendLink !== null && t.price > 0 && (
                    <div className="tt-friend-link">
                      <p className="pn-num">
                        Ticket amigo <strong>{formatMoney(friendPrice(t.price, t.friendPercent))}</strong>
                      </p>
                      <button type="button" className="pn-btn is-secondary is-sm" onClick={() => void copyLink(t.friendLink!)}>
                        Copiar link<span className="fe-sr"> de ticket amigo de {t.name}</span>
                      </button>
                      <button type="button" className="pn-btn is-ghost is-sm" aria-disabled={pending} aria-busy={busy === `link:${t.id}`} onClick={() => changeLink(t)}>
                        {busy === `link:${t.id}` ? 'Cambiando…' : 'Cambiar link'}
                        <span className="fe-sr"> de ticket amigo de {t.name}</span>
                      </button>
                    </div>
                  )}
                  {t.kind === 'venta' && <Sold ticket={t} />}
                  <div className="tt-actions">
                    <button type="button" className="pn-btn is-secondary" data-opens={t.id} onClick={() => show(t.id)}>
                      Editar<span className="fe-sr"> {t.name}</span>
                    </button>
                    {t.kind === 'venta' && (t.price > 0 || t.paused) && (
                      <button
                        type="button"
                        className="pn-btn is-ghost"
                        aria-disabled={pending}
                        aria-busy={busy === `pausar:${t.id}`}
                        onClick={() =>
                          run(
                            `pausar:${t.id}`,
                            () => setPaused(eventId, t.id, !t.paused),
                            (result) => (!t.paused ? `${t.name} pausado` : result.error === undefined && result.live ? `${t.name} ya está en la web` : `${t.name} reanudado`),
                          )
                        }
                      >
                        {busy === `pausar:${t.id}` ? (t.paused ? 'Reanudando…' : 'Pausando…') : t.paused ? 'Reanudar' : 'Pausar'}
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
      </section>
      ))}

      <div className="tt-fee-row">
        <span>Cargo por servicio</span>
        <InlineNumber
          className="is-fee"
          label="Cargo por servicio, en porcentaje"
          display={`${formatPercent(feePercent)} %`}
          initial={formatPercent(feePercent)}
          suffix="%"
          savedText="Guardado"
          save={async (typed, seen) => {
            const result = await saveFee(eventId, typed, parsePercent(seen))
            return result && { error: result.error, now: result.now === undefined ? undefined : formatPercent(result.now) }
          }}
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

/** Hasta qué hora vale el QR y qué paga el que llega después. */
function Late({ ticket: { validUntil, lateFee } }: { ticket: TicketView }) {
  if (!validUntil || !lateFee) return null
  return (
    <p className="pn-num">
      Vale hasta las <strong>{formatHour(validUntil)}</strong>. Después, multa de <strong>{formatMoney(lateFee)}</strong>
    </p>
  )
}

function Courtesy({ ticket }: { ticket: TicketView }) {
  return (
    <>
      <Late ticket={ticket} />
      <p className="pn-num">
        <strong>{ticket.issued}</strong> {ticket.issued === 1 ? 'entregada' : 'entregadas'}
      </p>
    </>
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
