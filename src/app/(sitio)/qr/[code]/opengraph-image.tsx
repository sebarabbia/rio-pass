import { formatLongNight, formatTime } from '@/lib/format'
import { OG_CONTENT_TYPE, OG_SIZE, renderOgCard } from '@/lib/og'
import type { TicketKind } from '@/lib/rewards-shared'
import { getRrppPass } from '@/lib/rrpp-pass'
import { createPublicClient } from '@/lib/supabase/public'

export const alt = 'Tu QR para entrar a Rio'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

const KICKER: Record<TicketKind, string> = {
  invitacion: 'Invitación sin cargo',
  entrada: 'Entrada',
  rrpp: 'QR de RRPP',
  premio: 'Entrada canjeada con puntos',
}

// Vista previa del link que el RRPP manda por WhatsApp: el invitado ve el flyer y su nombre.
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const pass = await getRrppPass(code).catch(() => null)
  if (pass) return renderOgCard({ kicker: 'QR de RRPP', title: pass.name, lines: pass.season ? [pass.season] : [] })
  const { data } = /^[A-Za-z0-9_-]{16,64}$/.test(code)
    ? await createPublicClient().rpc('get_ticket_by_code', { _code: code })
    : { data: null }
  const ticket = data?.[0]
  if (!ticket) return renderOgCard({ kicker: 'Rio', title: 'Los viernes son más lindos en Rio' })
  return renderOgCard({
    kicker: KICKER[ticket.kind],
    title: ticket.event_name,
    lines: [
      ...(ticket.holder_name ? [`Para ${ticket.holder_name}`] : []),
      `${formatLongNight(ticket.event_starts_at).replace(/ de \d{4}$/, '')} · ${formatTime(ticket.event_starts_at)} h`,
    ],
    flyerPath: ticket.event_flyer_path,
  })
}
