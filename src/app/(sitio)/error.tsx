'use client'

import { useEffect } from 'react'
import { Link } from '@/components/Link'

// Si una página del sitio falla, se dice en castellano y con cómo seguir (sin esto aparece la
// pantalla genérica en inglés). En la copia de Cloudflare no llega `retry`: se recarga la página.
export default function SiteError({ error, retry }: { error: unknown; retry?: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="page center">
      <h1 className="page-title">No pudimos cargar esta página</h1>
      <p className="muted">Revisá tu conexión y probá de nuevo.</p>
      <button type="button" className="btn btn-primary" onClick={() => (retry ? retry() : location.reload())}>
        Probar de nuevo
      </button>
      <Link href="/" className="btn btn-secondary">Ver próximas fechas</Link>
    </div>
  )
}
