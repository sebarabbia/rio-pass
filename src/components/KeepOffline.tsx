'use client'

import { useEffect } from 'react'
import { keepTrying } from '@/lib/offline'

/** El QR queda guardado en el celular: en la fila, con la señal saturada, se abre igual. */
export function KeepOffline() {
  useEffect(() => keepTrying(), [])
  return null
}
