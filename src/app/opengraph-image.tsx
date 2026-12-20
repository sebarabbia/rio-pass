import { OG_CONTENT_TYPE, OG_SIZE, renderOgCard } from '@/lib/og'

export const alt = 'Los viernes son más lindos en Rio'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

export default async function Image() {
  return renderOgCard({
    kicker: 'Temporada de verano · Paraná',
    title: 'Los viernes son más lindos en Rio.',
    lines: ['Próximas fechas, entradas y RIO REWARDS.'],
  })
}
