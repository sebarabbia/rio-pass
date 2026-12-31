// Rio Pass · Edge Function "mails"
// Envía lo que hay en la cola public.email_outbox (la llenan triggers de la base: compra,
// devolución, entrada pasada o anulada, invitación, QR entregados a un RRPP). La despierta la base al instante y un cron reintenta.
//   POST /mails   envía lo pendiente. Es pública, pero no recibe datos: llamarla de más no hace nada.
//   GET  /mails   { configured }
//
// Hoy sale por Gmail (secretos GMAIL_USER y GMAIL_APP_PASSWORD). Para pasar a un dominio
// propio alcanza con cambiar deliver(). Supabase bloquea los puertos 25 y 587: va por 465.

import { Buffer } from 'node:buffer'
import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'
import QRCode from 'npm:qrcode@1.5.4'
import { deliveryMail, invitationMail, purchaseMail, refundMail, transferMail, voidedMail, type EventView, type Mail, type OrderView, type TicketView } from './render.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? (JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default as string)
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://rio-pass.vercel.app').replace(/\/$/, '')
const GMAIL_USER = (Deno.env.get('GMAIL_USER') ?? '').trim()
// Google la muestra en grupos de 4 con espacios: se aceptan igual.
const GMAIL_PASS = (Deno.env.get('GMAIL_APP_PASSWORD') ?? '').replace(/\s+/g, '')
const CONFIGURED = Boolean(GMAIL_USER && GMAIL_PASS)

const BATCH = 5
// Minutos hasta el próximo intento. Suman más de un día: el tope diario de Gmail se libera en 24 h.
const BACKOFF = [1, 5, 15, 60, 180, 360, 720, 720]

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

type Row = { id: string; kind: 'compra' | 'devolucion' | 'pasada' | 'anulada' | 'invitacion' | 'entrega'; order_id: string | null; ticket_id: string | null; ticket_ids?: string[] | null; to_email: string; requested_by: string | null; attempts: number }
type Built = { mail: Mail; tickets: TicketView[] }

// ---------------------------------------------------------------- Envío

let transport: ReturnType<typeof nodemailer.createTransport> | null = null

function connection() {
  return (transport ??= nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_PASS },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  }))
}

async function deliver(to: string, id: string, { mail, tickets }: Built) {
  const attachments = await Promise.all(
    tickets.map(async ({ code, cid }, i) => ({
      filename: `entrada-${i + 1}.png`,
      content: Buffer.from(await QRCode.toBuffer(`${SITE_URL}/qr/${code}`, { type: 'png', errorCorrectionLevel: 'M', margin: 4, scale: 12 })),
      contentType: 'image/png',
      cid,
      contentDisposition: 'inline' as const,
      // El que usa Gmail para encontrar la imagen adentro del mensaje.
      headers: { 'X-Attachment-Id': cid },
    })),
  )
  await connection().sendMail({
    from: { name: 'Rio', address: GMAIL_USER },
    to: { name: '', address: to },
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    attachments,
    // Con el dominio real de la cuenta: uno inventado suma puntos para caer en spam.
    messageId: `<${id}@${GMAIL_USER.split('@')[1]}>`,
  })
}

// ---------------------------------------------------------------- Contenido (siempre con el estado actual)

const TICKET = 'id, code, order_position, holder_name, holder_email, status, ticket_types(*)'

function view(t: { id: string; code: string; order_position: number | null; holder_name: string | null; ticket_types: unknown }): TicketView {
  const type = t.ticket_types as { name?: string; valid_until?: string | null; late_fee?: number | null } | null
  return { code: t.code, cid: `qr.${t.id}@${new URL(SITE_URL).host}`, position: t.order_position, holder: t.holder_name, sector: type?.name ?? null, late: type?.valid_until && type.late_fee ? { until: type.valid_until.slice(0, 5), fee: Number(type.late_fee) } : null }
}

function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data
}

type OrderRow = { id: string; number: string; total: number; service_fee?: number; order_items: { name: string; quantity: number; unit_price: number }[] }

function orderView(o: OrderRow, count: number): OrderView {
  return {
    id: o.id,
    number: o.number,
    total: Number(o.total),
    count,
    fee: Number(o.service_fee ?? 0),
    lines: o.order_items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price: Number(i.unit_price) })),
  }
}

const isPast = (e: EventView) => new Date(e.starts_at).getTime() < Date.now() - 12 * 60 * 60 * 1000

type EventRow = EventView & { status: string }
const EVENT = 'events(name, starts_at, venue, status)'

/** Arma el mail, o devuelve null si ya no corresponde mandarlo (se devolvió, se pasó, se anuló, ya fue la fecha). */
async function build(row: Row): Promise<Built | null> {
  if (row.kind === 'compra' || row.kind === 'devolucion') return await buildOrder(row)
  if (row.kind === 'entrega') return await buildDelivery(row)
  return row.kind === 'invitacion' ? await buildInvitation(row) : await buildTicket(row)
}

async function buildOrder(row: Row): Promise<Built | null> {
  const order = must(
    // Con «*» anda también con una base que todavía no tenga service_fee.
    await admin.from('orders').select(`*, order_items(name, quantity, unit_price), ${EVENT}`).eq('id', row.order_id!).maybeSingle(),
  )
  const event = order?.events as unknown as EventRow | null
  if (!order || !event) return null

  if (row.kind === 'compra') {
    // Con la fecha cancelada no se manda ningún QR; los avisos de devolución sí.
    if (event.status === 'cancelado' || order.status !== 'pagado' || isPast(event)) return null
    // Solo las que siguen siendo de quien compró: las que pasó a otra persona tienen otro dueño y otro QR.
    const all = must(await admin.from('tickets').select(`${TICKET}, user_id`).eq('order_id', order.id).order('order_position')) ?? []
    const tickets = all.filter((t) => t.user_id === order.user_id && t.status === 'valido').map(view)
    if (!tickets.length) return null
    return {
      mail: purchaseMail(SITE_URL, event, orderView(order, all.length), tickets),
      tickets,
    }
  }

  if (order.status !== 'reembolsado') return null
  const payment = must(await admin.from('payments').select('method:raw->>payment_type_id').eq('order_id', order.id).eq('status', 'reembolsado').limit(1).maybeSingle())
  return { mail: refundMail(event, orderView(order, 0), (payment as { method?: string } | null)?.method ?? null), tickets: [] }
}

/** Todos los QR que se le mandaron juntos y siguen siendo suyos. */
async function buildInvitation(row: Row): Promise<Built | null> {
  const all = must(await admin.from('tickets').select(`${TICKET}, ${EVENT}`).in('id', row.ticket_ids ?? [row.ticket_id!]).order('id')) ?? []
  const event = all[0]?.events as unknown as EventRow | undefined
  if (!event || event.status === 'cancelado' || isPast(event)) return null
  const tickets = all.filter((t) => t.status === 'valido' && t.holder_email?.toLowerCase() === row.to_email.toLowerCase()).map(view)
  return tickets.length ? { mail: invitationMail(SITE_URL, event, tickets), tickets } : null
}

/** Los que le entregaron a un RRPP: cuántos tiene para invitar, y el suyo, que es el mismo toda la temporada. */
async function buildDelivery(row: Row): Promise<Built | null> {
  const own = must(await admin.from('tickets').select(`${TICKET}, user_id, event_id, ${EVENT}`).eq('id', row.ticket_id!).maybeSingle())
  const event = own?.events as unknown as EventRow | null
  if (!own || !event || own.status !== 'valido' || event.status !== 'publicado' || isPast(event)) return null
  const spare = await admin
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', own.event_id)
    .eq('rrpp_id', own.user_id)
    .eq('user_id', own.user_id)
    .eq('kind', 'invitacion')
    .eq('status', 'valido')
  if (spare.error) throw new Error(spare.error.message)
  const pass = await admin.rpc('get_rrpp_pass', { _code: own.code }).maybeSingle()
  // PGRST202: una base que todavía no tiene el QR de temporada.
  if (pass.error && pass.error.code !== 'PGRST202') throw new Error(pass.error.message)
  const code = (pass.data as { code?: string } | null)?.code ?? own.code
  const mine = { ...view({ ...own, code }), sector: 'RRPP', late: null }
  return { mail: deliveryMail(SITE_URL, event, own.event_id, mine, spare.count ?? 0), tickets: [mine] }
}

/** Los de una sola entrada. La fecha sale de la entrada y no del pedido: una invitación que se pasa no tiene pedido. */
async function buildTicket(row: Row): Promise<Built | null> {
  const ticket = must(await admin.from('tickets').select(`${TICKET}, ${EVENT}`).eq('id', row.ticket_id!).maybeSingle())
  const event = ticket?.events as unknown as EventRow | null
  if (!ticket || !event || ticket.holder_email?.toLowerCase() !== row.to_email.toLowerCase() || isPast(event)) return null
  if (row.kind === 'anulada') return ticket.status === 'anulado' ? { mail: voidedMail(event, !row.order_id), tickets: [] } : null
  if (ticket.status !== 'valido' || event.status === 'cancelado') return null
  const mine = view(ticket)
  const sender = row.requested_by ? must(await admin.from('profiles').select('full_name').eq('id', row.requested_by).maybeSingle()) : null
  return { mail: transferMail(SITE_URL, event, mine, sender?.full_name || null, !row.order_id), tickets: [mine] }
}

// ---------------------------------------------------------------- Cola

async function handle(row: Row) {
  let patch: Record<string, unknown>
  try {
    const built = await build(row)
    if (built) await deliver(row.to_email, row.id, built)
    patch = built ? { status: 'enviado', sent_at: new Date().toISOString(), last_error: null } : { status: 'descartado' }
  } catch (err) {
    const message = String((err as Error)?.message ?? err).slice(0, 300)
    console.error('mail', row.id, row.kind, `intento ${row.attempts}`, message)
    const wait = BACKOFF[row.attempts - 1]
    patch =
      wait === undefined
        ? { status: 'error', last_error: message }
        : { status: 'pendiente', last_error: message, next_attempt_at: new Date(Date.now() + wait * 60_000).toISOString() }
  }
  // Si esto falla, el mail ya salió: se insiste para no mandarlo de nuevo.
  for (let i = 0; i < 3; i++) {
    const { error } = await admin.from('email_outbox').update(patch).eq('id', row.id)
    if (!error) return
    console.error('mail estado', row.id, error.message)
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)))
  }
}

async function drain() {
  const { data, error } = await admin.rpc('claim_emails', { _limit: BATCH })
  if (error) return console.error('claim_emails', error.message)
  const rows = (data ?? []) as Row[]
  if (!rows.length) return
  // Si Gmail rechaza la clave, no es culpa de estos mails: se esperan sin gastarles intentos.
  const denied = await connection().verify().then(() => false, (err: { code?: string }) => err.code === 'EAUTH')
  if (denied) {
    console.error('Gmail rechazó GMAIL_USER / GMAIL_APP_PASSWORD')
    const later = new Date(Date.now() + 15 * 60_000).toISOString()
    for (const row of rows) {
      await admin
        .from('email_outbox')
        .update({ status: 'pendiente', attempts: row.attempts - 1, last_error: 'Gmail rechazó la clave', next_attempt_at: later })
        .eq('id', row.id)
    }
    return
  }
  for (const row of rows) await handle(row)
  // Quedan más: sigue otra ejecución (cada una tiene poco tiempo de procesador).
  if (rows.length === BATCH) await fetch(`${SUPABASE_URL}/functions/v1/mails`, { method: 'POST' }).then((r) => r.body?.cancel()).catch(() => {})
}

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

Deno.serve((req) => {
  if (req.method === 'POST' && CONFIGURED) EdgeRuntime.waitUntil(drain())
  return new Response(JSON.stringify({ configured: CONFIGURED }), {
    status: req.method === 'POST' ? 202 : 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
