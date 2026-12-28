import { OG_CONTENT_TYPE, OG_SIZE } from '@/lib/og'
import { getFriendOffer } from '@/lib/sales'
import EventImage from '../../eventos/[slug]/opengraph-image'

export const alt = 'Flyer y datos de la fecha en Rio'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

/** La misma vista previa que la página de la fecha. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const offer = await getFriendOffer(code).catch(() => null)
  return EventImage({ params: Promise.resolve({ slug: offer?.eventSlug ?? '' }) })
}
