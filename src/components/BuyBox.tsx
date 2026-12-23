'use client'

import { Link } from '@/components/Link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { buyTickets } from '@/actions/sales'
import { formatMoney } from '@/lib/format'
import { formatPoints, type Discount } from '@/lib/rewards-shared'
import type { OfferItem } from '@/lib/sales'
import { INSTAGRAM } from '@/lib/venue'

const MAX = 6

/**
 * Cuánto descuenta un canje sobre la entrada más cara. Tiene que dar lo mismo que
 * create_ticket_order en la base: redondeado a pesos y, si es 0 o no deja precio, no aplica.
 * Se calcula en centavos para no arrastrar decimales.
 */
function discountFor(price: number, percent: number) {
  const amount = Math.round((Math.round(price * 100) * percent) / 10_000)
  return amount > 0 && amount < price ? amount : 0
}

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

/** Elegir sectores y cantidades y pagar con Mercado Pago (Checkout Pro). */
export function BuyBox({ eventSlug, eventId, offer, loggedIn, pointsPerTicket, discounts }: Props) {
  const router = useRouter()
  const [qty, setQty] = useState<Record<string, number>>({})
  const [useDiscount, setUseDiscount] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [redirecting, setRedirecting] = useState(false)
  const busy = pending || redirecting

  // Al volver de Mercado Pago con "atrás", el navegador puede mostrar la página como quedó.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setRedirecting(false)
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
    return { ...o, limit, selected: Math.min(qty[o.ticket_type_id] ?? 0, limit) }
  })
  const picked = rows.filter((r) => r.selected > 0)
  const count = picked.reduce((sum, r) => sum + r.selected, 0)
  const subtotal = picked.reduce((sum, r) => sum + r.selected * r.price, 0)
  const anyOnSale = rows.some((r) => r.limit > 0)

  const voucher = discounts[0]
  const saving = voucher && useDiscount ? discountFor(Math.max(0, ...picked.map((r) => r.price)), voucher.discount_percent) : 0
  const total = subtotal - saving
  const loginHref = `/ingresar?next=${encodeURIComponent(`/eventos/${eventSlug}#entradas`)}`

  function setAmount(id: string, amount: number) {
    if (busy) return
    setError(null)
    setQty((prev) => ({ ...prev, [id]: amount }))
  }

  function buy() {
    setError(null)
    startTransition(async () => {
      const items = picked.map((r) => ({ ticket_type_id: r.ticket_type_id, quantity: r.selected, price: r.price }))
      let result: Awaited<ReturnType<typeof buyTickets>>
      try {
        result = await buyTickets(eventId, items, saving > 0 ? voucher.id : null)
      } catch {
        setError('No pudimos conectar. Revisá tu conexión y probá de nuevo.')
        return
      }
      if (result.url) {
        setRedirecting(true)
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
          const canAdd = r.selected < r.limit && count < MAX
          return (
            <li key={r.ticket_type_id} className={`tk-row${r.limit === 0 ? ' is-off' : ''}`}>
              <div className="tk-name">
                <h3>{r.name}</h3>
                {r.limit > 0 && r.available !== null && r.available <= 20 && (
                  <p className="tk-left">{r.available === 1 ? 'Queda 1' : `Quedan ${r.available}`}</p>
                )}
              </div>
              {r.description && <p className="tk-desc">{r.description}</p>}
              <p className="tk-price">{formatMoney(r.price)}</p>
              {r.limit === 0 ? (
                <p className="tk-off">{r.available === 0 ? 'Agotado' : 'No disponible ahora'}</p>
              ) : (
                // aria-disabled (y no disabled) para no perder el foco al llegar a un tope.
                <div className="tk-qty" role="group" aria-label={`Cantidad de ${r.name}`}>
                  <button
                    type="button"
                    onClick={() => r.selected > 0 && setAmount(r.ticket_type_id, r.selected - 1)}
                    aria-disabled={r.selected === 0 || busy}
                    aria-label="Una menos"
                  >
                    −
                  </button>
                  <output aria-live="polite">{r.selected}</output>
                  <button
                    type="button"
                    onClick={() => canAdd && setAmount(r.ticket_type_id, r.selected + 1)}
                    aria-disabled={!canAdd || busy}
                    aria-label="Una más"
                  >
                    +
                  </button>
                </div>
              )}
            </li>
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
            {saving > 0 && (
              <>
                <p>
                  <span>Subtotal</span>
                  <span>{formatMoney(subtotal)}</span>
                </p>
                <p className="is-saving">
                  <span>Descuento RIO REWARDS</span>
                  <span>−{formatMoney(saving)}</span>
                </p>
              </>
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
                {redirecting
                  ? 'Yendo a Mercado Pago…'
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
