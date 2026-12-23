'use client'

import NextLink from 'next/link'
import { useState, type ComponentProps } from 'react'

type Props = ComponentProps<typeof NextLink> & {
  /** Para el botón que casi todos tocan: la página de destino se baja apenas aparece. */
  eager?: boolean
}

/**
 * El Link del sitio: baja la página de destino recién cuando la persona apoya el dedo (o el
 * mouse) sobre él. El de Next la baja apenas el link aparece en pantalla, y entre el menú, el
 * pie y las fechas eso era un tercio de los pedidos de cada visita. El plan gratis tiene un
 * tope mensual de pedidos, así que se gastan solo en lo que se va a abrir.
 */
export function Link({ eager = false, onPointerEnter, onFocus, ...props }: Props) {
  const [wanted, setWanted] = useState(eager)
  return (
    <NextLink
      {...props}
      prefetch={wanted ? null : false}
      onPointerEnter={(e) => { setWanted(true); onPointerEnter?.(e) }}
      onFocus={(e) => { setWanted(true); onFocus?.(e) }}
    />
  )
}
