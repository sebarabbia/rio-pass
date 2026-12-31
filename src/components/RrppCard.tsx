import { Link } from '@/components/Link'
import { Logo } from '@/components/Logo'
import { dateParts, formatShortNight } from '@/lib/format'
import type { RrppPass } from '@/lib/rrpp-pass'
import { getOrigin, qrSvg, ticketUrl } from '@/lib/site'

/**
 * La tarjeta del RRPP: su QR de toda la temporada, con las fechas abajo y tildadas las que ya entró.
 * Con `link`, un botón la abre en su propia página (ahí queda guardada en el celular).
 */
export async function RrppCard({ pass, link = false, as: Title = 'h2' }: { pass: RrppPass; link?: boolean; as?: 'h1' | 'h2' }) {
  const svg = await qrSvg(ticketUrl(await getOrigin(), pass.code))
  return (
    <section className={`rrpp-card${pass.active ? '' : ' is-off'}`} aria-label="Tu QR de RRPP">
      <div className="rrpp-card-head">
        <Logo className="rrpp-card-logo" />
        <p className="rrpp-card-tag">RRPP</p>
      </div>
      {!pass.active && <p className="ticket-banner" role="alert">Este QR ya no permite el ingreso.</p>}
      <div className="rrpp-card-qr" role="img" aria-label="Código QR de ingreso" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="rrpp-card-who">
        <Title className="rrpp-card-name">{pass.name}</Title>
        {pass.season && <p className="rrpp-card-season">{pass.season}</p>}
      </div>
      {pass.dates.length > 0 && (
        <ul className="rrpp-card-dates" aria-label="Fechas en las que vale">
          {pass.dates.map((d) => {
            const { day, month } = dateParts(d.starts_at)
            const used = d.status === 'usado'
            return (
              <li key={d.id} className={used ? 'is-used' : undefined}>
                <span className="sr-only">{formatShortNight(d.starts_at)}{used ? ', ya entraste' : ''}</span>
                <span aria-hidden="true">
                  <strong>{used ? '✓' : day}</strong>
                  {used ? `${day} ${month}` : month}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {link && <Link href={`/qr/${pass.code}`} eager className="btn rrpp-card-btn">Abrir mi QR</Link>}
    </section>
  )
}
