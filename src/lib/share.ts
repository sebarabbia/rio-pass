import { formatMoney } from '@/lib/format'

// Armado de mensajes y links para compartir invitaciones (sirve en cliente y servidor).

/** Cuántos QR se le pueden mandar juntos a una persona (igual que en issue_invitations). */
export const MAX_INVITATIONS = 20

/** La entrada que viene elegida: la normal, la primera que no sea VIP ni +25 (igual que private.default_ticket_type). */
export function defaultTicketType<T extends { name: string }>(types: T[]): T | undefined {
  return types.find((t) => !/vip|\+ ?25/i.test(t.name)) ?? types[0]
}

/**
 * Número para wa.me en formato internacional sin "+". Para celulares argentinos
 * cargados como "343 456 7890" (10 dígitos) agrega 549. Si no hay número, null
 * (wa.me abre WhatsApp para elegir el contacto).
 */
export function whatsappNumber(phone: string | null | undefined) {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0')) digits = digits.slice(1)
  if (digits.startsWith('54')) return digits
  if (digits.length === 10) return `549${digits}`
  return digits
}

export function invitationMessage({ holderName, eventName, when, urls }: { holderName: string; eventName: string; when: string; urls: string[] }) {
  const name = holderName.trim().split(/\s+/)[0]
  if (urls.length > 1) {
    return [
      `¡Hola ${name}! Te dejo ${urls.length} QR sin cargo para ${eventName} (${when}) en Rio. Es uno por persona:`,
      ...urls.map((url, i) => `${i + 1}. ${url}`),
      'Abrilos y sacales una captura (en la playa a veces no hay señal). Se muestran en la puerta.',
    ].join('\n')
  }
  return [
    `¡Hola ${name}! Te dejo tu QR sin cargo para ${eventName} (${when}) en Rio.`,
    urls[0],
    'Abrilo y sacale una captura (en la playa a veces no hay señal). Mostralo en la puerta.',
  ].join('\n')
}

/** "Vale hasta las 2:30, después hay una multa de $ 5.000." null: vale toda la noche. */
export function lateText(type: { valid_until: string | null; late_fee: number | null } | null | undefined) {
  if (!type?.valid_until || !type.late_fee) return null
  return `Vale hasta las ${type.valid_until.slice(0, 5).replace(/^0/, '')}, después hay una multa de ${formatMoney(type.late_fee)}.`
}

/** El aviso que manda un organizador. No lleva el QR: es la entrada de esa persona, y le llega solo a ella. */
export function courtesyNotice({ name, count, eventName, when, email, origin, late }: { name: string; count: number; eventName: string; when: string; email: string | null; origin: string; late?: string | null }) {
  const first = name.trim().split(/\s+/)[0]
  return `¡Hola ${first}! Tenés ${count === 1 ? 'un QR' : `${count} QR`} sin cargo para ${eventName} (${when}) en Rio. ${count === 1 ? 'Está' : 'Están'} en tu mail${email ? ` (${email})` : ''} y en tu cuenta: ${origin}/cuenta${late ? `\n${late}` : ''}`
}

export function whatsappLink(phone: string | null | undefined, text: string) {
  const number = whatsappNumber(phone)
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`
}
