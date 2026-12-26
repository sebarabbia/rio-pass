'use client'

/** «Guardar» del perfil: hacer organizador a alguien abre la plata y los permisos, así que se pregunta. */
export function SaveProfile({ name, ask, pending }: { name: string; ask: boolean; pending: boolean }) {
  return (
    <button
      type="submit"
      className="pn-btn is-sm"
      disabled={pending}
      aria-busy={pending}
      onClick={(e) => {
        if (ask && !confirm(`¿Darle acceso total al panel a ${name}? Va a poder ver la plata, devolver compras y cambiar permisos.`)) e.preventDefault()
      }}
    >
      {pending ? 'Guardando…' : 'Guardar'}
    </button>
  )
}
