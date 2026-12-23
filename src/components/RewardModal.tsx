'use client'

import { useLayoutEffect, useRef } from 'react'

/**
 * Ventana modal con <dialog> nativo: atrapa el foco, cierra con Esc y lo devuelve al botón
 * que la abrió. Mientras `busy`, no se puede cerrar. Se monta abierta: para cerrarla, el padre
 * deja de renderizarla cuando recibe onClose.
 */
export function RewardModal({
  titleId,
  busy = false,
  className = 'rw-dialog',
  onClose,
  children,
}: {
  titleId: string
  busy?: boolean
  /** Prefijo de los estilos: el panel usa los suyos. */
  className?: string
  onClose: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const shown = useRef(false)

  // Al navegar, Next esconde la página sin desmontarla: si el modal quedara abierto,
  // dejaría bloqueada la pantalla siguiente. Por eso se cierra en la limpieza.
  useLayoutEffect(() => {
    const dialog = ref.current
    shown.current = true
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      shown.current = false
      dialog?.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (busy) e.preventDefault()
      }}
      onClose={(e) => {
        const dialog = e.currentTarget
        if (dialog.open) return
        // Chrome deja forzar el cierre con Esc dos veces: con un canje en curso, se vuelve a abrir.
        if (busy && shown.current) dialog.showModal()
        else onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) e.currentTarget.close()
      }}
    >
      <div className={`${className}-body`}>
        {children}
        <button type="button" className={`${className}-close`} aria-label="Cerrar" disabled={busy} onClick={() => ref.current?.close()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </dialog>
  )
}

/** Título de cada paso: recibe el foco al aparecer, así el lector de pantalla anuncia el cambio. */
export function RewardModalTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="rw-dialog-title" tabIndex={-1} ref={focusTitle}>
      {children}
    </h2>
  )
}

function focusTitle(el: HTMLHeadingElement | null) {
  el?.focus()
}
