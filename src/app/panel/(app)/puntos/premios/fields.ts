// Campos de un premio y su validación. La usan el formulario (para avisar antes de subir la
// foto) y la Server Action (que es la que vale).
import type { Tables } from '@/lib/database.types'
import { REWARD_KIND_LABEL, type RewardKind } from '@/lib/rewards-shared'

export const REWARD_COLUMNS =
  'id, name, description, photo_path, points, kind, window_start, window_end, discount_percent, caja_weight, stock, is_active, sort_order'

export type Reward = Pick<
  Tables<'rewards'>,
  | 'id'
  | 'name'
  | 'description'
  | 'photo_path'
  | 'points'
  | 'kind'
  | 'window_start'
  | 'window_end'
  | 'discount_percent'
  | 'caja_weight'
  | 'stock'
  | 'is_active'
  | 'sort_order'
>

/** Lo que se guarda desde el formulario (la foto va aparte). */
export type RewardFields = Omit<Reward, 'id' | 'photo_path'>

/** Los tipos con el nombre que lee el organizador ("tu compra" es para el cliente). */
export const KIND_LABEL: Record<RewardKind, string> = { ...REWARD_KIND_LABEL, descuento: 'Descuento en la compra' }

export const KIND_HINT: Record<RewardKind, string> = {
  retiro: 'Se canjea la noche del evento y se entrega en la puerta al mostrar el QR.',
  entrada: 'Se canjea para una fecha publicada, que no sea secreta y que tenga cupo de QR sin cargo.',
  descuento: 'Se aplica a una entrada al comprar en la web.',
  caja: 'Al abrirla toca uno de los otros premios. No se sortea otra caja.',
}

export const KINDS: RewardKind[] = ['retiro', 'entrada', 'descuento', 'caja']

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

type Parsed = { fields: RewardFields; error?: undefined } | { fields?: undefined; error: string; field: string }

/** Largo como lo cuenta Postgres (char_length). */
const chars = (text: string) => [...text].length

/** "12" -> 12; vacío, decimales, letras o fuera de rango -> null. */
function whole(raw: string, min: number, max: number) {
  if (!/^\d{1,7}$/.test(raw)) return null
  const n = Number(raw)
  return n >= min && n <= max ? n : null
}

/** Lee el formulario y respeta las reglas de la tabla: lo que no corresponde al tipo va vacío. */
export function parseReward(formData: FormData): Parsed {
  const text = (key: string) => String(formData.get(key) ?? '').trim().replace(/\s+/g, ' ')

  const name = text('name')
  if (chars(name) < 2 || chars(name) > 60) return { error: 'El nombre tiene que tener entre 2 y 60 caracteres.', field: 'name' }
  const points = whole(text('points'), 1, 100_000)
  if (points === null) return { error: 'Los puntos tienen que ser un número entero de 1 a 100.000.', field: 'points' }
  const kind = KINDS.find((k) => k === text('kind'))
  if (!kind) return { error: 'Elegí el tipo de premio.', field: 'kind' }

  let windowStart: string | null = null
  let windowEnd: string | null = null
  if (kind === 'retiro') {
    windowStart = text('windowStart') || null
    windowEnd = text('windowEnd') || null
    if (Boolean(windowStart) !== Boolean(windowEnd)) {
      return { error: 'Completá las dos horas o dejá las dos vacías.', field: windowStart ? 'windowEnd' : 'windowStart' }
    }
    if (windowStart && windowEnd) {
      if (!TIME_RE.test(windowStart)) return { error: 'La hora de inicio no es válida.', field: 'windowStart' }
      if (!TIME_RE.test(windowEnd)) return { error: 'La hora de fin no es válida.', field: 'windowEnd' }
      // Con la misma hora la franja no dura nada y el premio no se podría canjear nunca.
      if (windowStart === windowEnd) return { error: 'Las dos horas son iguales: poné una franja o dejalas vacías.', field: 'windowEnd' }
    }
  }

  const discountPercent = kind === 'descuento' ? whole(text('discountPercent'), 5, 90) : null
  if (kind === 'descuento' && discountPercent === null) {
    return { error: 'El descuento tiene que ser un número entero de 5 a 90.', field: 'discountPercent' }
  }

  const description = text('description')
  if (chars(description) > 200) return { error: 'La descripción es muy larga (máximo 200 caracteres).', field: 'description' }

  const rawStock = text('stock')
  const stock = rawStock === '' ? null : whole(rawStock, 0, 1_000_000)
  if (rawStock !== '' && stock === null) {
    return { error: 'El stock tiene que ser un número entero (o dejalo vacío para no tener límite).', field: 'stock' }
  }

  const cajaWeight = kind === 'caja' ? 0 : whole(text('cajaWeight'), 0, 1000)
  if (cajaWeight === null) {
    return { error: 'Qué tan seguido sale en la caja sorpresa tiene que ser un número entero de 0 a 1000.', field: 'cajaWeight' }
  }
  const sortOrder = whole(text('sortOrder'), 0, 9999)
  if (sortOrder === null) return { error: 'El orden tiene que ser un número entero de 0 a 9999.', field: 'sortOrder' }

  return {
    fields: {
      name,
      points,
      kind,
      window_start: windowStart,
      window_end: windowEnd,
      discount_percent: discountPercent,
      description,
      stock,
      caja_weight: cajaWeight,
      sort_order: sortOrder,
      is_active: formData.get('isActive') === 'on',
    },
  }
}
