'use client'

import { Link } from '@/components/Link'
import { useRouter } from 'next/navigation'
import { Fragment, useEffect, useState, useTransition } from 'react'
import { buyTickets } from '@/actions/sales'
import { formatMoney, formatSaleStart } from '@/lib/format'
import { formatPoints, type Discount } from '@/lib/rewards-shared'
import type { OfferItem } from '@/lib/sales'
import { friendPrice, MAX_PER_ORDER, quote, serviceFee } from '@/lib/sales-shared'
import { INSTAGRAM } from '@/lib/venue'

const MAX = MAX_PER_ORDER

/** Los tickets amigo se guardan junto a las entradas, con su propia clave. */
const friendKey = (ticketTypeId: string) => `amigo:${ticketTypeId}`

// Lo elegido viaja en la pestaña mientras la persona ingresa (Google vuelve a la misma pestaña).
const pickedKey = (eventId: string) => `rio-elegidas:${eventId}`

function keepPicked(eventId: string, qty: Record<string, number>) {
  try {
    sessionStorage.setItem(pickedKey(eventId), JSON.stringify(qty))
  } catch {
    /* sin almacenamiento: elige de nuevo al volver */
  }
}

function takePicked(eventId: string): Record<string, number> | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(pickedKey(eventId)) ?? 'null')
    sessionStorage.removeItem(pickedKey(eventId))
    if (!saved || typeof saved !== 'object') return null
    const entries = Object.entries(saved).filter(([, n]) => Number.isInteger(n) && n > 0 && n <= MAX)
    return entries.length > 0 ? Object.fromEntries(entries) : null
  } catch {
    return null
  }
}

type Props = {
  eventSlug: string
  eventId: string
  offer: OfferItem[]
  loggedIn: boolean
  /** Lo que suma cada entrada comprada (points_rules.compra). En 0 no se muestra. */
  pointsPerTicket: number
  /** Descuentos canjeados que puede usar acá, de mayor a menor. */
  discounts: Discount[]
}

/** Elegir entradas y cantidades y pagar con Mercado Pago (Checkout Pro). */
export function BuyBox({ eventSlug, eventId, offer, loggedIn, pointsPerTicket, discounts }: Props) {
  const router = useRouter()
  const [qty, setQty] = useState<Record<string, number>>({})
  const [useDiscount, setUseDiscount] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [redirecting, setRedirecting] = useState<string | null>(null)
  const busy = pending || redirecting !== null

  // Al volver de Mercado Pago con "atrás", el navegador puede mostrar la página como quedó.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setRedirecting(null)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  // Si eligió antes de ingresar, al volver encuentra lo que había elegido.
  useEffect(() => {
    const saved = takePicked(eventId)
    if (saved) startTransition(() => setQty(saved))
  }, [eventId])

  // Si al actualizarse la disponibilidad queda menos que lo elegido, se cuenta lo que hay.
  const rows = offer.map((o) => {
    const limit = o.on_sale ? Math.min(o.available ?? MAX, MAX) : 0
    const selected = Math.min(qty[o.ticket_type_id] ?? 0, limit)
    // Ticket amigo: hasta uno por cada entrada a precio completo, y salen del mismo cupo.
    const friends = o.friend_percent ? Math.min(qty[friendKey(o.ticket_type_id)] ?? 0, selected, limit - selected) : 0
    return { ...o, limit, selected, friends }
  })
  const picked = rows.filter((r) => r.selected > 0)
  const count = picked.reduce((sum, r) => sum + r.selected + r.friends, 0)
  const anyOnSale = rows.some((r) => r.limit > 0)

  const voucher = discounts[0]
  const { subtotal, saving, fee, total } = quote(picked, voucher && useDiscount ? voucher.discount_percent : null)
  const loginHref = `/ingresar?next=${encodeURIComponent(`/eventos/${eventSlug}#entradas`)}`

  function setAmount(id: string, selected: number, friends: number) {
    if (busy) return
    setError(null)
    setQty((prev) => ({ ...prev, [id]: selected, [friendKey(id)]: Math.min(friends, selected) }))
  }

  function buy() {
    setError(null)
    startTransition(async () => {
      const items = picked.map((r) => ({
        ticket_type_id: r.ticket_type_id,
        quantity: r.selected,
        friend: r.friends,
        price: r.price,
        friend_percent: r.friend_percent,
        service_fee_percent: r.service_fee_percent,
      }))
      let result: Awaited<ReturnType<typeof buyTickets>>
      try {
        result = await buyTickets(eventId, items, total, saving > 0 ? voucher.id : null)
      } catch {
        setError('No pudimos conectar. Revisá tu conexión y probá de nuevo.')
        return
      }
      if (result.url) {
        // La fecha de prueba no pasa por Mercado Pago: sigue en este mismo sitio.
        setRedirecting(result.url.startsWith('/') ? 'Un segundo…' : 'Yendo a Mercado Pago…')
        window.location.href = result.url
        return
      }
      if (result.needsLogin) {
        keepPicked(eventId, qty)
        router.push(loginHref)
        return
      }
      setError(result.error ?? 'No se pudo iniciar el pago.')
      router.refresh() // puede haber cambiado el cupo o el descuento
    })
  }

  return (
    <section className="tk" aria-labelledby="tk-title">
      <header className="tk-head">
        <h2 id="tk-title" className="tk-title">
          Entradas
        </h2>
        {anyOnSale && pointsPerTicket > 0 && (
          <p className="tk-badge">{count > 0 ? `Sumás ${formatPoints(count * pointsPerTicket)}` : `+${formatPoints(pointsPerTicket)} por entrada`}</p>
        )}
      </header>

      <div className="tk-cols" aria-hidden="true">
        <span>Entrada</span>
        <span>Valor</span>
        <span>Cantidad</span>
      </div>
      <ul className="tk-list">
        {rows.map((r) => {
          const id = r.ticket_type_id
          const room = r.selected + r.friends < r.limit && count < MAX
          const friend = r.friend_percent && r.limit > 0 ? friendPrice(r.price, r.friend_percent) : null
          return (
            <Fragment key={id}>
              <li className={`tk-row${r.limit === 0 ? ' is-off' : ''}${friend !== null ? ' has-friend' : ''}`}>
                <div className="tk-name">
                  <h3>{r.name}</h3>
                  {r.limit > 0 && r.available !== null && r.available <= 20 && (
                    <p className="tk-left">{r.available === 1 ? 'Queda 1' : `Quedan ${r.available}`}</p>
                  )}
                </div>
                {r.description && <p className="tk-desc">{r.description}</p>}
                <p className="tk-price">{formatMoney(r.price)}</p>
                {r.limit > 0 && <Fee price={r.price} percent={r.service_fee_percent} />}
                {r.limit === 0 ? (
                  <p className="tk-off">{r.available === 0 ? 'Agotado' : r.sales_start_at ? `Desde el ${formatSaleStart(r.sales_start_at)}` : 'Terminó la venta'}</p>
                ) : (
                  <Stepper
                    label={`Cantidad de ${r.name}`}
                    value={r.selected}
                    canAdd={room}
                    busy={busy}
                    onChange={(n) => setAmount(id, n, r.friends)}
                  />
                )}
              </li>
              {friend !== null && (
                <li className="tk-row is-friend">
                  <div className="tk-name">
                    <h4>Ticket amigo</h4>
                  </div>
                  <p className="tk-desc">
                    Por cada entrada, una {r.friend_percent === 50 ? 'a mitad de precio' : `con ${r.friend_percent}% de descuento`}
                  </p>
                  <p className="tk-price">{formatMoney(friend)}</p>
                  <Fee price={friend} percent={r.service_fee_percent} />
                  <Stepper
                    label={`Cantidad de ticket amigo de ${r.name}`}
                    value={r.friends}
                    canAdd={room && r.friends < r.selected}
                    busy={busy}
                    onChange={(n) => setAmount(id, r.selected, n)}
                  />
                </li>
              )}
            </Fragment>
          )
        })}
      </ul>

      {!anyOnSale && (
        <p className="tk-small">
          {rows.every((r) => r.available === 0) ? 'Se agotaron las entradas online.' : 'En este momento no hay entradas a la venta.'}{' '}
          Podés pedirle tu QR sin cargo a uno de nuestros RRPP: están entre los seguidos de{' '}
          <a href={INSTAGRAM.url} target="_blank" rel="noreferrer">{INSTAGRAM.handle}</a>.
        </p>
      )}

      {anyOnSale && (
        <div className="tk-foot">
          {voucher && (
            <div className="tk-discount">
              <label className="tk-check">
                <input
                  type="checkbox"
                  checked={useDiscount}
                  disabled={busy}
                  onChange={(e) => {
                    setError(null)
                    setUseDiscount(e.target.checked)
                  }}
                  aria-describedby="tk-discount-help"
                />
                <span>Usar mi descuento del {voucher.discount_percent}%</span>
              </label>
              <p id="tk-discount-help" className="tk-small">
                {discounts.length > 1 && `Tenés ${discounts.length} descuentos y se usa el mejor. `}
                Vale para una sola entrada, la más cara que elijas.
                {useDiscount && count > 0 && saving === 0 && ' En esta compra no se puede aplicar.'}
              </p>
            </div>
          )}

          <div className="tk-sum" aria-live="polite">
            {(saving > 0 || fee > 0) && (
              <p>
                <span>Subtotal</span>
                <span>{formatMoney(subtotal)}</span>
              </p>
            )}
            {saving > 0 && (
              <p className="is-saving">
                <span>Descuento RIO REWARDS</span>
                <span>−{formatMoney(saving)}</span>
              </p>
            )}
            {fee > 0 && (
              <p>
                <span>Cargo por servicio</span>
                <span>{formatMoney(fee)}</span>
              </p>
            )}
            {count > 0 && (
              <p className="is-total">
                <span>Total</span>
                <strong>{formatMoney(total)}</strong>
              </p>
            )}
            {count >= MAX && <p className="tk-small">Llegaste al máximo de {MAX} entradas por compra.</p>}
          </div>

          {/* En el celular, con algo elegido, queda fijo abajo (evento.css). */}
          <div className={`tk-pay${count > 0 ? ' is-on' : ''}`}>
            {error && (
              <p className="tk-error" role="alert">
                {error}
              </p>
            )}
            <p className="tk-pay-total" aria-hidden="true">
              <span>Total</span>
              <strong>{formatMoney(total)}</strong>
            </p>
            {loggedIn ? (
              <button type="button" className="btn btn-primary btn-block" onClick={buy} disabled={count === 0 || busy} aria-busy={busy}>
                {redirecting !== null
                  ? redirecting
                  : pending
                    ? 'Reservando…'
                    : count === 0
                      ? 'Elegí tus entradas'
                      : `Pagar ${count} ${count === 1 ? 'entrada' : 'entradas'}`}
              </button>
            ) : (
              <Link href={loginHref} eager className="btn btn-primary btn-block" onClick={() => keepPicked(eventId, qty)}>
                {count > 0 ? 'Continuar' : 'Ingresá para comprar'}
              </Link>
            )}
          </div>

        </div>
      )}
    </section>
  )
}

/** Como en Passline: el cargo se ve al lado del precio, no recién al pagar. */
function Fee({ price, percent }: { price: number; percent: number }) {
  const fee = serviceFee(price, percent)
  return fee > 0 ? <p className="tk-fee">+ {formatMoney(fee)} de cargo por servicio</p> : null
}

type StepperProps = { label: string; value: number; canAdd: boolean; busy: boolean; onChange: (value: number) => void }

function Stepper({ label, value, canAdd, busy, onChange }: StepperProps) {
  return (
    // aria-disabled (y no disabled) para no perder el foco al llegar a un tope.
    <div className="tk-qty" role="group" aria-label={label}>
      <button type="button" onClick={() => value > 0 && onChange(value - 1)} aria-disabled={value === 0 || busy} aria-label="Una menos">
        −
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => canAdd && onChange(value + 1)} aria-disabled={!canAdd || busy} aria-label="Una más">
        +
      </button>
    </div>
  )
}
