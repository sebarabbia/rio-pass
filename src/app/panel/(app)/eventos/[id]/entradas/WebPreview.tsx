import { formatMoney, formatSaleStart } from '@/lib/format'
import { friendPrice, serviceFee } from '@/lib/sales-shared'

export type OfferRow = {
  ticket_type_id: string
  name: string
  description: string | null
  price: number
  available: number | null
  on_sale: boolean
  /** Cuándo empieza a venderse; null si ya empezó o no tiene fecha. */
  sales_start_at: string | null
  friend_percent: number | null
}

type Props = {
  /** Como se llama la fecha en la web (si es secreta, el nombre tapado). */
  title: string
  when: string
  offer: OfferRow[]
  feePercent: number
  /** Por qué no hay nada para comprar, cuando la web no muestra ningún ticket. */
  reasons: string[]
}

/** Lo que ve la gente: sale de la misma función de la base que usa la página de la fecha. */
export function WebPreview({ title, when, offer, feePercent, reasons }: Props) {
  return (
    <section className="tt-preview" aria-labelledby="h-vista">
      <h2 id="h-vista" className="pn-panel-title">
        Así se ve en la web
      </h2>
      <div className="tt-web">
        <p className="tt-web-title">{title}</p>
        <p className="tt-web-when">{when}</p>
        {offer.length === 0 ? (
          <div className="tt-web-none">
            <strong>Nada a la venta</strong>
            <ul>
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="tt-web-list">
            {offer.map((o) => {
              const off = !o.on_sale || o.available === 0
              const fee = serviceFee(o.price, feePercent)
              return (
                <li key={o.ticket_type_id} className={off ? 'is-off' : undefined}>
                  <div>
                    <strong className="tt-web-name">{o.name}</strong>
                    {o.description && <span>{o.description}</span>}
                    {!off && o.friend_percent !== null && <span>Ticket amigo {formatMoney(friendPrice(o.price, o.friend_percent))}</span>}
                    {!off && o.available !== null && o.available <= 20 && <span className="is-few">{o.available === 1 ? 'Queda 1' : `Quedan ${o.available}`}</span>}
                  </div>
                  <div className="tt-web-price pn-num">
                    <strong>{formatMoney(o.price)}</strong>
                    {off ? <span>{o.available === 0 ? 'Agotado' : o.sales_start_at ? `Desde el ${formatSaleStart(o.sales_start_at)}` : 'Terminó la venta'}</span> : fee > 0 && <span>+ {formatMoney(fee)}</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
