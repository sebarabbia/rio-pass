'use client'

import { useFormStatus } from 'react-dom'

/** «Guardar» del perfil: hacer organizador a alguien abre la plata y los permisos, así que se pregunta. */
export function SaveProfile({ name }: { name: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      className="pn-btn is-secondary is-sm"
      disabled={pending}
      onClick={(e) => {
        const select = e.currentTarget.form?.elements.namedItem('profile')
        if (!(select instanceof HTMLSelectElement) || select.value !== 'organizador') return
        if (!confirm(`¿Darle acceso total al panel a ${name}? Va a poder ver la plata, devolver compras y cambiar permisos.`)) e.preventDefault()
      }}
    >
      {pending ? '…' : 'Guardar'}
    </button>
  )
}
