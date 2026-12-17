/** Mientras carga una sección del panel (fallback de <Suspense>). */
export function PanelLoading({ label = 'Cargando…' }: { label?: string }) {
  return (
    <p className="pn-muted" role="status">
      {label}
    </p>
  )
}
