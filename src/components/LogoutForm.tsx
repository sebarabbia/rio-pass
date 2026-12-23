'use client'

import type { ReactNode } from 'react'
import { logout } from '@/app/auth/actions'
import { forgetEverything } from '@/app/panel/puerta/store'
import { forgetPages } from '@/lib/offline'

/** Cerrar sesión. Antes borra del celular lo que se había guardado para usar sin internet. */
export function LogoutForm({ from, className, ask, children }: { from?: 'panel'; className?: string; ask?: () => boolean; children: ReactNode }) {
  return (
    <form
      action={async (data) => {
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
            alert('Sin conexión no se puede salir. Probá cuando vuelva la señal.')
            e.preventDefault()
          } else if (ask && !ask()) e.preventDefault()
        }}
      >
        {children}
      </button>
    </form>
  )
}
