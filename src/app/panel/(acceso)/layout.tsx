import { Logo } from '@/components/Logo'
import { RiverLine } from '@/components/RiverLine'

// Pantallas de entrada al panel (ingreso y "sin acceso"): mitad noche con la marca y
// mitad clara con el formulario.
export default function PanelAccessLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="pn-gate">
      <div className="pn-gate-art">
        <Logo className="pn-gate-logo" title="Rio" />
        <RiverLine className="pn-gate-river" />
        <p className="pn-gate-claim">El panel de Rio: las fechas, las entradas y la puerta de cada noche.</p>
      </div>
      <div className="pn-gate-body">
        <div className="pn-gate-card">{children}</div>
      </div>
    </main>
  )
}
