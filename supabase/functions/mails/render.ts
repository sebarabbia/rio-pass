// Mails de Rio Pass: arma asunto, HTML y texto. Sin red ni base, para poder verlos en local.
// Tablas y estilos en línea: es lo único que respetan todos los programas de mail.

/** `cid`: cómo se llama su imagen adentro del mail. `late`: hasta qué hora vale ("02:30") y la multa por llegar después; null, toda la noche. */
export type TicketView = { late?: { until: string; fee: number } | null; code: string; cid: string; position: number | null; sector: string | null; holder: string | null }
export type EventView = { name: string; starts_at: string; venue: string }
/** `lines`: lo que se compró. `fee`: el cargo por servicio de toda la compra (ya está en `total`). */
export type OrderView = { id: string; number: string; total: number; count: number; fee: number; lines: { name: string; quantity: number; unit_price: number }[] }
export type Mail = { subject: string; html: string; text: string }

const TZ = 'America/Argentina/Buenos_Aires'
const day = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const time = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2, minimumFractionDigits: 0 })

/** Los nombres los escribe la gente: se escapan siempre. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 150)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** La noche: si abre de madrugada (antes de las 8) lleva el día anterior. Igual que nightOf en src/lib/format.ts. */
const night = (iso: string) => {
  const start = new Date(iso)
  return time.format(start) < '08:00' ? new Date(start.getTime() - 24 * 60 * 60 * 1000) : start
}
/** "Viernes 5 de febrero de 2027" y "01:00 h", igual que en la web. */
const date = (e: EventView) => cap(day.format(night(e.starts_at)).replace(',', ''))
const hour = (e: EventView) => `${time.format(new Date(e.starts_at))}\u00a0h`
const when = (e: EventView) => `${date(e)} · ${hour(e)}`
/** Mismo punto exacto que src/lib/venue.ts. */
const mapsUrl = (venue: string) =>
  /\barenas\b/i.test(venue)
    ? 'https://maps.app.goo.gl/iZquWeJRRhdPxBvf7'
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, Paraná, Entre Ríos`)}`

const FONT = "font-family:Helvetica,Arial,sans-serif;"
const SERIF = "font-family:Georgia,'Times New Roman',serif;"
const p = (html: string, extra = '') => `<p style="margin:0 0 14px;${FONT}font-size:16px;line-height:1.5;color:#1f2b2e;${extra}">${html}</p>`
const small = (html: string) => p(html, 'font-size:14px;color:#5a6466;')
const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr><td bgcolor="#2B3A3F" style="border-radius:6px;"><a href="${esc(href)}" style="display:inline-block;padding:14px 24px;${FONT}font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">${esc(label)}</a></td></tr></table>`

// «light only»: sin eso, la app de Gmail en modo oscuro da vuelta los colores. Nada de texto escondido
// (el típico resumen invisible): a Gmail le parece sospechoso, y a un mail sospechoso le saca las imágenes.
function layout(title: string, body: string, why = 'Te escribimos por una compra de entradas en nuestra web.') {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><style>:root{color-scheme:light only;}</style><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#e9ebe9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e9ebe9"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;">
<tr><td bgcolor="#2B3A3F" style="padding:20px 28px;${SERIF}font-size:30px;color:#E2C58C;">RIO</td></tr>
<tr><td style="padding:28px 28px 14px;"><h1 style="margin:0 0 14px;${SERIF}font-size:28px;line-height:1.15;font-weight:normal;color:#1f2b2e;">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:14px 28px 22px;border-top:1px solid #d9dddb;${FONT}font-size:13px;line-height:1.5;color:#5a6466;">Rio, Paraná, Entre Ríos. ${esc(why)}</td></tr>
</table></td></tr></table></body></html>`
}

/** Cada dato, con un link si lleva a algún lado. */
function facts(rows: [label: string, value: string, href?: string][]) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border-top:1px solid #d9dddb;">${rows
    .map(
      ([k, v, href]) =>
        `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid #d9dddb;${FONT}font-size:14px;color:#5a6466;white-space:nowrap;" valign="top">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid #d9dddb;${FONT}font-size:15px;font-weight:bold;color:#1f2b2e;" valign="top">${href ? `<a href="${esc(href)}" style="color:#1f2b2e;">${esc(v)}</a>` : esc(v)}</td></tr>`,
    )
    .join('')}</table>`
}

/** El detalle de la compra: cada línea, el cargo por servicio y el total. */
const orderRows = (o: OrderView): [string, string][] => [
  ...o.lines.map((l): [string, string] => [`${l.quantity} × ${l.name}`, money.format(l.unit_price * l.quantity)]),
  ...(o.fee > 0 ? [['Cargo por servicio', money.format(o.fee)] as [string, string]] : []),
]
function receipt(o: OrderView, totalLabel: string) {
  const cell = 'padding:7px 0;border-bottom:1px solid #d9dddb;'
  const rows = orderRows(o).map(
    ([k, v]) =>
      `<tr><td style="${cell}padding-right:12px;${FONT}font-size:15px;line-height:1.35;color:#1f2b2e;" valign="top">${esc(k)}</td><td align="right" style="${cell}${FONT}font-size:15px;color:#1f2b2e;white-space:nowrap;" valign="top">${esc(v)}</td></tr>`,
  )
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${rows.join('')}<tr><td style="padding:9px 12px 0 0;${FONT}font-size:16px;font-weight:bold;color:#1f2b2e;">${esc(totalLabel)}</td><td align="right" style="padding:9px 0 0;${FONT}font-size:18px;font-weight:bold;color:#1f2b2e;white-space:nowrap;">${esc(money.format(o.total))}</td></tr></table>`
}
const receiptText = (o: OrderView, totalLabel: string) => [...orderRows(o), [totalLabel, money.format(o.total)]].map(([k, v]) => `${k}: ${v}`).join('\n')

const label = (t: TicketView, total: number) => (t.position && total > 1 ? `Entrada ${t.position} de ${total}` : 'Tu entrada')

/** Hasta qué hora vale, en los datos y en el texto. Los de un mismo mail son del mismo tipo. */
const lateRow = (t: TicketView): [string, string][] => (t.late ? [['Vale hasta', `${t.late.until.replace(/^0/, '')}\u00a0h. Después, multa de ${money.format(t.late.fee)}`]] : [])
const lateLine = (t: TicketView) => lateRow(t).map(([k, v]) => `\n${k}: ${v}`).join('')

/** El QR va adentro del mail, así se ve sin conexión. Si la app de mail no muestra la imagen (Gmail lo hace
 *  cuando no conoce a quien escribe), se abre igual: el botón y la imagen misma llevan a la entrada. */
function ticketBlock(t: TicketView, total: number, site: string, title = label(t, total)) {
  const href = `${site}/qr/${t.code}`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #cfd5d3;"><tr><td align="center" style="padding:20px 16px;">
<p style="margin:0 0 2px;${FONT}font-size:17px;font-weight:bold;color:#1f2b2e;">${esc(title)}</p>
<p style="margin:0 0 12px;${FONT}font-size:15px;color:#5a6466;">${esc([t.sector, t.holder].filter(Boolean).join(' - '))}</p>
<a href="${esc(href)}" style="display:block;width:246px;margin:0 auto 16px;color:#1f2b2e;text-decoration:none;"><img src="cid:${t.cid}" width="246" height="246" alt="Tocá acá para ver tu QR" style="display:block;width:246px;height:246px;border:0;background:#ffffff;${FONT}font-size:16px;font-weight:bold;color:#1f2b2e;"></a>
${button(href, 'Abrir mi QR')}
</td></tr></table>`
}

const RULES = 'Cada QR sirve para un solo ingreso y entra quien lo muestra primero: no lo publiques. Podés mostrarlo desde el celular, desde este mail o en una captura.'

export function purchaseMail(site: string, event: EventView, order: OrderView, tickets: TicketView[]): Mail {
  const many = tickets.length > 1
  const title = many ? 'Tus entradas están listas' : 'Tu entrada está lista'
  const html = layout(
    title,
    p(`Confirmamos tu compra para <strong>${esc(event.name)}</strong>. ${many ? 'Acá tenés un QR por cada entrada.' : 'Este es tu QR para entrar.'}`) +
      facts([['Fecha', date(event)], ['Hora', hour(event)], ['Lugar', event.venue, mapsUrl(event.venue)], ['Compra', order.number]]) +
      receipt(order, 'Total') +
      tickets.map((t) => ticketBlock(t, order.count, site)).join('') +
      small(RULES) +
      small(
        `¿Compraste para alguien más? Desde <a href="${esc(`${site}/compra/${order.id}`)}" style="color:#2B3A3F;font-weight:bold;">tu compra</a> podés pasarle su entrada: le llega a su mail con un QR nuevo.`,
      ),
  )
  const text = [
    `Confirmamos tu compra para ${event.name}.`,
    `${when(event)}\n${event.venue}\nCompra ${order.number}`,
    receiptText(order, 'Total'),
    ...tickets.map((t) => `${label(t, order.count)}${t.sector ? ` (${t.sector})` : ''}: ${site}/qr/${t.code}`),
    RULES,
    `Ver en tu cuenta: ${site}/compra/${order.id}`,
  ].join('\n\n')
  return { subject: oneLine(`${many ? 'Tus entradas' : 'Tu entrada'} para ${event.name}`), html, text }
}

export function transferMail(site: string, event: EventView, ticket: TicketView, from: string | null, gift = false): Mail {
  const who = from ? oneLine(from) : 'Alguien'
  const html = layout(
    'Te pasaron una entrada',
    p(`<strong>${esc(who)}</strong> te pasó una entrada para <strong>${esc(event.name)}</strong>. Este QR es nuevo y es solo tuyo.`) +
      facts([['Fecha', date(event)], ['Hora', hour(event)], ['Lugar', event.venue, mapsUrl(event.venue)], ...lateRow(ticket)]) +
      ticketBlock({ ...ticket, position: null }, 1, site) +
      small(RULES) +
      small(`También la ves en <a href="${esc(site)}/cuenta" style="color:#2B3A3F;">tu cuenta de Rio</a>, entrando con este mismo mail.`),
    gift ? 'Te escribimos porque te pasaron un QR.' : undefined,
  )
  const text = `${who} te pasó una entrada para ${event.name}.\n\n${when(event)}\n${event.venue}${lateLine(ticket)}\n\nTu entrada: ${site}/qr/${ticket.code}\n\n${RULES}`
  return { subject: oneLine(`Te pasaron una entrada para ${event.name}`), html, text }
}

/** No dice quién invita: la gente no tiene que enterarse de quién es del staff. */
export function invitationMail(site: string, event: EventView, tickets: TicketView[]): Mail {
  const n = tickets.length
  const intro = n > 1 ? `Acá tenés ${n} QR: cada uno es para una persona.` : 'Este es tu QR para entrar.'
  const html = layout(
    n > 1 ? `Tenés ${n} invitaciones` : 'Tenés una invitación',
    p(`Te invitaron a <strong>${esc(event.name)}</strong>. ${intro}`) +
      facts([['Fecha', date(event)], ['Hora', hour(event)], ['Lugar', event.venue, mapsUrl(event.venue)], ...lateRow(tickets[0])]) +
      tickets.map((t, i) => ticketBlock({ ...t, position: i + 1 }, n, site)).join('') +
      small(RULES) +
      small(
        n > 1
          ? `Desde <a href="${esc(site)}/cuenta" style="color:#2B3A3F;">tu cuenta de Rio</a>, entrando con este mismo mail, podés transferirle a cada persona el suyo.`
          : `También la ves en <a href="${esc(site)}/cuenta" style="color:#2B3A3F;">tu cuenta de Rio</a>, entrando con este mismo mail.`,
      ),
    'Te escribimos porque te mandaron una invitación.',
  )
  const links = tickets.map((t, i) => `${label({ ...t, position: i + 1 }, n)}: ${site}/qr/${t.code}`).join('\n')
  const text = `Te invitaron a ${event.name}. ${intro}\n\n${when(event)}\n${event.venue}${lateLine(tickets[0])}\n\n${links}\n\n${RULES}`
  return { subject: oneLine(`${n > 1 ? 'Tus invitaciones' : 'Tu invitación'} para ${event.name}`), html, text }
}

export function refundMail(event: EventView, order: OrderView, method: string | null): Mail {
  const how =
    method === 'credit_card'
      ? 'Vuelve a la tarjeta de crédito con la que pagaste. Según el banco y la fecha de cierre, puede tardar unos días o aparecer en el próximo resumen.'
      : method === 'debit_card' || method === 'prepaid_card'
        ? 'Vuelve a la tarjeta con la que pagaste. Según el banco, puede tardar unos días.'
        : method === 'account_money'
          ? 'Vuelve a tu cuenta de Mercado Pago.'
          : 'Vuelve al medio con el que pagaste. Según cuál sea, puede tardar unos días.'
  const html = layout(
    'Te devolvimos la compra',
    p(`Devolvimos el pago de tu compra para <strong>${esc(event.name)}</strong>. Los QR de esa compra ya no sirven para entrar.`) +
      facts([['Compra', order.number]]) +
      receipt(order, 'Total devuelto') +
      p(how),
  )
  const text = `Devolvimos el pago de tu compra para ${event.name}. Los QR de esa compra ya no sirven para entrar.\n\nCompra ${order.number}\n${receiptText(order, 'Total devuelto')}\n\n${how}`
  return { subject: oneLine(`Te devolvimos tu compra para ${event.name}`), html, text }
}

/** Al RRPP, cuando le entregan los de la fecha: cuántos tiene para invitar y el suyo, que es el mismo toda la temporada. */
export function deliveryMail(site: string, event: EventView, eventId: string, ticket: TicketView, spare: number): Mail {
  const url = `${site}/rrpp/${eventId}`
  const count = `Tenés ${spare} QR para invitar a`
  const html = layout(
    spare > 0 ? 'Ya podés invitar' : 'Este es tu QR',
    (spare > 0
      ? p(`${count} <strong>${esc(event.name)}</strong>. Transferíselos a tus invitados desde la web.`)
      : p(`Con este QR entrás a <strong>${esc(event.name)}</strong>.`)) +
      facts([['Fecha', date(event)], ['Hora', hour(event)], ['Lugar', event.venue, mapsUrl(event.venue)]]) +
      (spare > 0 ? `<div style="margin:0 0 22px;">${button(url, 'Invitar gente')}</div>` : '') +
      p('<strong>El tuyo es el mismo toda la temporada.</strong> Entrás una vez por fecha.') +
      ticketBlock({ ...ticket, position: null }, 1, site, 'Tu QR de RRPP') +
      small('Es personal: no lo publiques ni lo pases.'),
    'Te escribimos porque te entregaron tus QR para esta fecha.',
  )
  const text = [
    spare > 0 ? `${count} ${event.name}. Transferíselos desde la web: ${url}` : `Con tu QR entrás a ${event.name}.`,
    `${when(event)}\n${event.venue}`,
    `Tu QR, el mismo toda la temporada: ${site}/qr/${ticket.code}`,
  ].join('\n\n')
  return { subject: oneLine(spare > 0 ? `Tus QR para invitar a ${event.name}` : `Tu QR para ${event.name}`), html, text }
}

/** `gift`: era un QR sin cargo que alguien anuló, no una compra devuelta. */
export function voidedMail(event: EventView, gift = false): Mail {
  const line = gift
    ? 'El QR que te habían pasado se anuló, así que ya no sirve para entrar. Si tenés dudas, hablá con quien te lo pasó.'
    : 'La compra de la entrada que te habían pasado se devolvió, así que tu QR ya no sirve para entrar. Si tenés dudas, hablá con quien te la pasó.'
  return {
    subject: oneLine(`Tu entrada para ${event.name} se anuló`),
    html: layout('Tu entrada se anuló', facts([['Evento', event.name], ['Fecha', date(event)], ['Hora', hour(event)]]) + p(line), gift ? 'Te escribimos porque te habían pasado un QR.' : undefined),
    text: `${event.name}\n${when(event)}\n\n${line}`,
  }
}
