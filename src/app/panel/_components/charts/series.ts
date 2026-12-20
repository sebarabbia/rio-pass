import type { Origin } from '@/lib/dashboard'

// Orígenes de los QR en el orden fijo de todos los gráficos. El color va por origen
// (nunca por posición) y vive en resumen.css: pn-ch-c-compra, pn-ch-c-organizador, etc.

export const ORIGINS: Origin[] = ['compra', 'organizador', 'rrpp', 'pase', 'premio']

/** Los QR por día no traen los pases de RRPP. */
export const DAY_ORIGINS = ['compra', 'organizador', 'rrpp', 'premio'] as const satisfies readonly Origin[]

export const ORIGIN_LABEL: Record<Origin, string> = {
  compra: 'Compra online',
  organizador: 'Cortesías del panel',
  rrpp: 'Invitados de RRPP',
  pase: 'Pases de RRPP',
  premio: 'Canjeadas con puntos',
}
