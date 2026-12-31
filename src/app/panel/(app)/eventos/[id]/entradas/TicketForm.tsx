'use client'

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { toast } from '@/components/Toast'
import { cleanSectorName, sameSector, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { formatMoney } from '@/lib/format'
import { friendPrice as friendPriceOf } from '@/lib/sales-shared'
import { isNextControlFlow } from '../../../../_components/next-flow'
import { saveTicket } from './actions'
import { FRIEND_DEFAULT, FRIEND_MAX, LATE_DEFAULT, parsePercent, parsePrice, priceInput, type TicketKind, type TicketSeen, type TicketView } from './ticket-math'

type Props = {
  eventId: string
  /** Sin ticket es el formulario de uno nuevo. */
  ticket?: TicketView
  /** Precio que ya se había empezado a escribir en la lista. */
  draftPrice?: string
  /** Al crear: nombres para poner con un toque. */
  shortcuts?: string[]
  onDirty: () => void
  onClose: () => void
  onSaved: (name: string, live: boolean) => void
  /** Va al lado de Guardar y Cancelar (quitar el ticket). */
  extra?: React.ReactNode
}

/** Todos los datos de un ticket. Con un error conserva lo escrito y lleva el foco al campo. */
export function TicketForm({ eventId, ticket: current, draftPrice, shortcuts = [], onDirty, onClose, onSaved, extra }: Props) {
  const key = useId()
  const form = useRef<HTMLFormElement>(null)
  const [problem, setProblem] = useState<{ error: string; field?: string } | null>(null)
  const [pending, startTransition] = useTransition()
  // Como estaba al abrirlo: si la página se actualiza por detrás, lo que no se tocó no cuenta como cambiado.
  const [ticket] = useState(current)
  const [seen, setSeen] = useState<TicketSeen | null>(current ?? null)
  const [kind, setKind] = useState<TicketKind>(ticket?.kind ?? 'venta')
  const sale = kind === 'venta'
  const [allNight, setAllNight] = useState(ticket ? ticket.validUntil === null : true)
  const [name, setName] = useState(ticket?.name ?? '')
  const [price, setPrice] = useState(draftPrice ?? (ticket ? priceInput(ticket.price) : ''))
  const [friend, setFriend] = useState(ticket ? ticket.friendPercent !== null : false)
  const [friendPercent, setFriendPercent] = useState(String(ticket?.friendPercent ?? FRIEND_DEFAULT))

  const focusField = (field: string) => {
    const input = form.current?.elements.namedItem(field)
    if (input instanceof HTMLElement) input.focus()
  }

  useEffect(() => {
    if (problem?.field) focusField(problem.field)
  }, [problem])

  // Al abrir uno que ya existe se empieza por el nombre; uno nuevo, por los atajos.
  useEffect(() => {
    const first = form.current?.querySelector<HTMLElement>('.fe-suggest-chip') ?? form.current?.querySelector<HTMLElement>('input[name=name]')
    first?.focus()
  }, [])

  /** Marca el campo que hay que corregir y lo une a su error. */
  const check = (field: string) => (problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': `${key}-error` } : undefined)

  function pickKind(next: TicketKind) {
    setKind(next)
    // Lo de siempre: la cortesía tiene hora, la que se compra vale toda la noche. Se puede cambiar.
    setAllNight(ticket && ticket.kind === next ? ticket.validUntil === null : next === 'venta')
  }

  function onChange() {
    onDirty()
    setProblem(null)
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    // Un número o una fecha a medio escribir viaja vacío: sin esto, la cantidad quedaría "sin tope".
    const broken = Array.from(e.currentTarget.elements).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.badInput)
    if (broken) return setProblem({ error: 'Ese campo quedó a medio completar.', field: broken.name })

    const formData = new FormData(e.currentTarget)
    setProblem(null)
    startTransition(async () => {
      try {
        const result = await saveTicket(formData, seen)
        startTransition(() => {
          if (result.error === undefined) return onSaved(cleanSectorName(name), result.live)
          setProblem(result)
          // Ya se le mostró lo que hay ahora: si guarda de nuevo, es a propósito.
          if ('now' in result) setSeen((before) => before && { ...before, ...result.now })
        })
      } catch (err) {
        if (isNextControlFlow(err)) throw err
        setProblem({ error: 'No se pudo guardar. Revisá tu conexión y probá de nuevo.' })
      }
    })
  }

  const amount = parsePrice(price)
  const percent = parsePercent(friendPercent)
  const friendPrice = amount > 0 && percent >= 1 && percent <= FRIEND_MAX ? friendPriceOf(amount, percent) : null

  return (
    <form ref={form} onSubmit={onSubmit} onChange={onChange} className="pn-form tt-form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      {ticket && <input type="hidden" name="id" value={ticket.id} />}

      <fieldset className="tt-kind">
        <legend>Tipo</legend>
        {(['venta', 'cortesia'] as const).map((k) => (
          <label key={k}>
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => pickKind(k)} />
            <span>
              <strong>{k === 'venta' ? 'Venta' : 'Cortesía'}</strong>
              {k === 'venta' ? 'Se compra en la web' : 'Sin cargo, no sale en la web'}
            </span>
          </label>
        ))}
      </fieldset>

      {sale && shortcuts.length > 0 && (
        <div className="fe-suggest-list" role="group" aria-label="Atajos">
          {shortcuts.map((shortcut) => (
            <button
              key={shortcut}
              type="button"
              className="fe-suggest-chip"
              aria-pressed={sameSector(cleanSectorName(name), shortcut)}
              onClick={() => {
                setName(shortcut)
                onDirty()
                focusField('price')
              }}
            >
              {shortcut}
            </button>
          ))}
        </div>
      )}

      <label className="pn-field">
        <span>Nombre</span>
        <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={SECTOR_NAME_MAX} autoComplete="off" {...check('name')} />
      </label>
      {sale && <div className="tt-pair">
        <label className="pn-field">
          <span>Precio</span>
          <input name="price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="15.000" autoComplete="off" {...check('price')} />
        </label>
        <label className="pn-field">
          <span>Cantidad</span>
          <input name="quantity" type="number" inputMode="numeric" min={0} max={100000} defaultValue={ticket?.quantity ?? ''} placeholder="Sin tope" {...check('quantity')} />
        </label>
      </div>}
      <div className="tt-hours">
        <label className="tt-check">
          <input type="checkbox" name="allNight" checked={allNight} onChange={(e) => setAllNight(e.target.checked)} />
          <span>El QR vale toda la noche</span>
        </label>
        {!allNight && (
          <div className="tt-pair">
            <label className="pn-field">
              <span>Vale hasta las</span>
              <input name="validUntil" type="time" defaultValue={ticket?.validUntil ?? LATE_DEFAULT.until} {...check('validUntil')} />
            </label>
            <label className="pn-field">
              <span>Multa por llegar después</span>
              <input name="lateFee" inputMode="decimal" defaultValue={priceInput(ticket?.lateFee ?? LATE_DEFAULT.fee)} autoComplete="off" {...check('lateFee')} />
            </label>
          </div>
        )}
      </div>
      {sale && <label className="pn-field">
        <span>Descripción</span>
        <textarea name="description" className="fe-sector-desc" rows={2} maxLength={SECTOR_DESCRIPTION_MAX} defaultValue={ticket?.description} {...check('description')} />
      </label>}
      {sale && <div className="tt-pair is-dates">
        <label className="pn-field">
          <span>Empieza la venta</span>
          <input name="salesStart" type="datetime-local" defaultValue={ticket?.salesStart} {...check('salesStart')} />
        </label>
        <label className="pn-field">
          <span>Termina la venta</span>
          <input name="salesEnd" type="datetime-local" defaultValue={ticket?.salesEnd} {...check('salesEnd')} />
        </label>
      </div>}

      {sale && <div className="tt-friend">
        <label className="tt-check">
          <input type="checkbox" name="friend" checked={friend} onChange={(e) => setFriend(e.target.checked)} />
          <span>Ticket amigo</span>
        </label>
        {friend && (
          <>
            <span className="tt-inline-field">
              <input
                name="friendPercent"
                value={friendPercent}
                onChange={(e) => setFriendPercent(e.target.value)}
                inputMode="numeric"
                maxLength={3}
                autoComplete="off"
                aria-label="Descuento del ticket amigo, en porcentaje"
                {...check('friendPercent')}
              />
              <span aria-hidden="true">%</span>
            </span>
            {friendPrice !== null && <strong className="pn-num">{formatMoney(friendPrice)}</strong>}
          </>
        )}
      </div>}

      {problem && (
        <p id={`${key}-error`} className="pn-error" role="alert">
          {problem.error}
        </p>
      )}
      <div className="pn-actions">
        <button type="submit" className="pn-btn" disabled={pending} aria-busy={pending}>
          {pending ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="pn-btn is-ghost" onClick={onClose} disabled={pending}>
          Cancelar
        </button>
        {extra}
      </div>
    </form>
  )
}

/** Aviso al guardar: dice "ya está en la web" solo si la web ya lo vende. */
export function savedToast(name: string, live: boolean) {
  toast(live ? `${name} ya está en la web` : `${name} guardado`)
}
