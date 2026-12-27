// Valores por defecto de los eventos de Rio (compartidos entre cliente y servidor).
export const DEFAULT_VENUE = 'Complejo Arenas · Playas del Thompson'
export const DEFAULT_RRPP_QUOTA = 5 // incluye el QR propio del RRPP
export const DEFAULT_RRPP_CAP = 1000 // tope de QR sin cargo por fecha (RRPP y entradas canjeadas con puntos)

// Fechas secretas: en la web se ven con este nombre y una pista hasta que se revelan.
// Tiene que coincidir con la restricción events_bloqueada_sin_pistas de la base.
export const SECRET_EVENT_NAME = 'Fecha secreta'
export const HINT_MAX = 160

// ---------------------------------------------------------------- Sectores

/** Los de siempre: vienen tildados al crear una fecha. */
export const DEFAULT_SECTORS = ['General', 'VIP +25']
/** Otros que suelen hacer falta: se ofrecen sin tildar. */
export const SUGGESTED_SECTORS = ['Preventa', 'Mesa VIP']
export const MAX_SECTORS = 8
export const SECTOR_NAME_MAX = 60
export const SECTOR_DESCRIPTION_MAX = 300

/** Largo como lo cuenta Postgres (char_length): un emoji vale 1, no 2 como en .length. */
export const chars = (text: string) => [...text].length

export const cleanSectorName = (raw: string) => raw.trim().replace(/\s+/g, ' ')
/** Antes se llamaban «Sector General»: es el mismo ticket que «General». */
const withoutPrefix = (name: string) => name.replace(/^sector\s+(?=..)/i, '')
/** ¿Son el mismo ticket? Sin importar mayúsculas ni la palabra «Sector» de adelante. */
export const sameSector = (a: string, b: string) => withoutPrefix(a).toLowerCase() === withoutPrefix(b).toLowerCase()

/** Saca vacíos y repetidos (queda el primero que aparece). */
function uniqueSectors(raw: string[]) {
  const names: string[] = []
  for (const name of raw.map(cleanSectorName)) {
    if (name && !names.some((n) => sameSector(n, name))) names.push(name)
  }
  return names
}

/** Lo que se ofrece para tildar: los habituales, los ya usados en otras fechas y los sugeridos. */
export function sectorSuggestions(used: string[], max = 12) {
  return uniqueSectors([...DEFAULT_SECTORS, ...used.map((name) => withoutPrefix(cleanSectorName(name))), ...SUGGESTED_SECTORS]).slice(0, max)
}

/** Sectores elegidos al crear una fecha (varios campos "sector"), validados. */
export function readSectorNames(values: FormDataEntryValue[]): { names: string[] } | { error: string } {
  const names = uniqueSectors(values.map(String))
  if (names.length === 0) return { error: 'Elegí al menos un ticket para la fecha.' }
  if (names.length > MAX_SECTORS) return { error: `Elegí hasta ${MAX_SECTORS} tickets.` }
  const wrong = names.find((name) => chars(name) < 2 || chars(name) > SECTOR_NAME_MAX)
  if (wrong) return { error: `El nombre de cada ticket tiene que tener entre 2 y ${SECTOR_NAME_MAX} letras. Revisá «${wrong}».` }
  return { names }
}
