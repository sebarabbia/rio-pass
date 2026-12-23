'use client'

import type { ReactNode } from 'react'
import { logout } from '@/app/auth/actions'
import { forgetEverything } from '@/app/panel/puerta/store'
import { forgetPages } from '@/lib/offline'

const OFFLINE = 'Sin conexión no se puede salir. Probá cuando vuelva la señal.'

const isReachable = () =>
  fetch('/puerta.webmanifest', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000) }).then(
    (r) => r.ok,
    () => false,
  )

/** Cerrar sesión. Antes borra del celular lo que se había guardado para usar sin internet. */
export function LogoutForm({ from, className, ask, children }: { from?: 'panel'; className?: string; ask?: () => boolean; children: ReactNode }) {
  return (
    <form
      action={async (data) => {
        // Hay celulares que dicen tener red y no la tienen: se comprueba antes de borrar nada.
        if (!(await isReachable())) return alert(OFFLINE)
        await Promise.all([forgetPages(), forgetEverything()])
        await logout(data)
      }}
    >
      {from && <input type="hidden" name="from" value={from} />}
      <button
        type="submit"
        className={className}
        onClick={(e) => {
          // Sin conexión la sesión no se puede cerrar, y se borrarían los QR guardados.
          if (!navigator.onLine) {
            alert(OFFLINE)
            e.preventDefault()
          } else if (ask && !ask()) e.preventDefault()
        }}
      >
        {children}
      </button>
    </form>
  )
}
