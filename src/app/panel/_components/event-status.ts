/** Estado de una fecha tal como se muestra en el panel (texto y color del chip). */
export const STATUS_LABEL = { borrador: 'Borrador', publicado: 'Publicada', cancelado: 'Cancelada' } as const
export const STATUS_CHIP = { borrador: '', publicado: 'is-ok', cancelado: 'is-bad' } as const
