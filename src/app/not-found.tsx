import { Link } from '@/components/Link'
import { Logo } from '@/components/Logo'

// 404 para direcciones que no existen (fuera del layout del sitio).
export default function NotFound() {
  return (
    <main className="main">
      <div className="page center">
        <Link href="/" aria-label="Rio Pass, inicio">
          <Logo className="hero-logo" />
        </Link>
        <h1 className="page-title">No encontramos esta página</h1>
        <p className="muted">Revisá el link: puede que esté incompleto.</p>
        <Link href="/" className="btn btn-primary">Ver próximas fechas</Link>
      </div>
    </main>
  )
}
