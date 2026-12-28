// Cuentas de una compra. Van aparte de sales.ts (que es solo del servidor) porque BuyBox las hace en
// el navegador. Tienen que dar lo mismo que create_ticket_order en la base: todo en centavos, para no
// arrastrar decimales, y cada redondeo a pesos.

/** Tickets por compra. Igual que en create_ticket_order. */
export const MAX_PER_ORDER = 6

const cents = (amount: number) => Math.round(amount * 100)

/** Lo que se descuenta de un precio: el porcentaje, redondeado a pesos. */
const percentOff = (price: number, percent: number) => Math.round((cents(price) * percent) / 10_000)

/** Precio del ticket amigo. Igual que private.friend_price en la base. */
export function friendPrice(price: number, percent: number) {
  return (cents(price) - percentOff(price, percent) * 100) / 100
}

/** Cargo por servicio de una entrada, sobre lo que se paga por ella (el porcentaje puede tener decimales). */
export function serviceFee(price: number, percent: number) {
  return Math.round((cents(price) * cents(percent)) / 1_000_000)
}

/** Cuánto descuenta un canje de RIO REWARDS sobre una entrada. Si es 0 o no deja precio, no aplica. */
export function rewardSaving(price: number, percent: number) {
  const amount = percentOff(price, percent)
  return amount > 0 && amount * 100 < cents(price) ? amount : 0
}

export type QuoteLine = {
  price: number
  service_fee_percent: number
  selected: number
}

/** Lo que se paga por lo elegido. El descuento de Rewards va sobre una sola entrada: la más cara. */
export function quote(lines: QuoteLine[], discountPercent: number | null) {
  const best = lines.filter((l) => l.selected > 0).reduce<QuoteLine | null>((top, l) => (top && top.price >= l.price ? top : l), null)
  const saving = best && discountPercent ? rewardSaving(best.price, discountPercent) : 0
  let subtotal = 0
  let fee = 0
  for (const l of lines) {
    subtotal += cents(l.price) * l.selected
    fee += serviceFee(l.price, l.service_fee_percent) * l.selected
  }
  // Esa entrada paga el cargo sobre el precio ya rebajado.
  if (best && saving > 0) {
    fee += serviceFee((cents(best.price) - saving * 100) / 100, best.service_fee_percent) - serviceFee(best.price, best.service_fee_percent)
  }
  return { subtotal: subtotal / 100, saving, fee, total: (subtotal - saving * 100 + fee * 100) / 100 }
}
