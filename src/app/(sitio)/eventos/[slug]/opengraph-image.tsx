import { getPublicEvent } from '@/lib/events'
import { formatLongNight, formatTime } from '@/lib/format'
import { OG_CONTENT_TYPE, OG_SIZE, renderOgCard } from '@/lib/og'

export const alt = 'Flyer y datos de la fecha en Rio'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const event = await getPublicEvent(slug)
  if (!event) return renderOgCard({ kicker: 'Rio', title: 'Los viernes son más lindos en Rio' })
  const kicker = formatLongNight(event.starts_at).replace(/ de \d{4}$/, '')
  const lines = [`Desde las ${formatTime(event.starts_at)} h`, event.venue]
  // Fecha secreta: sin flyer (no hay) y con la pista como única seña.
  if (event.is_locked) {
    return renderOgCard({ kicker, title: event.name, lines: [event.hint ? `Pista: ${event.hint}` : 'Se revela pronto', ...lines] })
  }
  return renderOgCard({ kicker, title: event.name, lines, flyerPath: event.flyer_path ?? event.flyer_square_path })
}
