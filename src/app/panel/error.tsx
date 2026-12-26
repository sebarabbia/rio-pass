'use client'

import Link from 'next/link'
import { useEffect } from 'react'

// Si algo falla al cargar o al guardar, el panel lo dice en castellano y con cómo seguir
// (sin esto aparece la pantalla negra de Next, en inglés). En la copia de Cloudflare no llega `retry`.
export default function PanelError({ error, retry }: { error: unknown; retry?: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="pn-gate is-solo">
      <div className="pn-gate-body">
        <div className="pn-gate-card">
          <h1 className="pn-title">No pudimos cargar esta página</h1>
          <p className="pn-sub">Revisá tu conexión y probá de nuevo.</p>
          <div className="pn-actions">
            <button type="button" className="pn-btn" onClick={() => (retry ? retry() : location.reload())}>
              Probar de nuevo
            </button>
            <Link href="/panel" className="pn-btn is-secondary">Volver al panel</Link>
          </div>
        </div>
      </div>
    </main>
  )
}
