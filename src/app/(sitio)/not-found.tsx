import { Link } from '@/components/Link'

export default function NotFound() {
  return (
    <div className="page center">
      <p className="kicker">Error 404</p>
      <h1 className="page-title">No encontramos esta página</h1>
      <p className="muted">Revisá el link: puede que esté incompleto o que la fecha ya no esté publicada.</p>
      <Link href="/" className="btn btn-primary">Ver próximas fechas</Link>
    </div>
  )
}
