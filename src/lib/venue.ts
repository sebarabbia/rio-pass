/** El Instagram de Rio: entre sus seguidos están los RRPP. */
export const INSTAGRAM = { handle: '@rioviernes_', url: 'https://www.instagram.com/rioviernes_/' }

/** El punto exacto de Complejo Arenas: buscarlo por nombre en Maps no lleva a un lugar puntual. */
const ARENAS_MAPS = 'https://maps.app.goo.gl/iZquWeJRRhdPxBvf7'

/** Link de Google Maps del lugar de una fecha. Si algún día es en otro lado, lo busca por nombre. */
export function mapsUrl(venue: string) {
  if (/\barenas\b/i.test(venue)) return ARENAS_MAPS
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, Paraná, Entre Ríos`)}`
}
