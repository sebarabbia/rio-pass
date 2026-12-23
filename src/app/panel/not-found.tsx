import Link from 'next/link'

// 404 dentro del panel (una fecha que se borró, un link viejo): vuelve a Eventos.
export default function PanelNotFound() {
  return (
    <main className="pn-gate is-solo">
      <div className="pn-gate-body">
        <div className="pn-gate-card">
          <h1 className="pn-title">No encontramos esta página del panel</h1>
          <p className="pn-sub">Puede que la fecha se haya borrado o que el link sea viejo.</p>
          <div className="pn-actions">
            <Link href="/panel/eventos" className="pn-btn">Ir a Eventos</Link>
          </div>
        </div>
      </div>
    </main>
  )
}
