import { formatMoment, formatTime } from '@/lib/format'
import { getDoorReport } from '@/lib/door-report'
import { formatCount, plural } from '../../../_components/charts/format'

/** Los celulares de la puerta, los QR que entraron dos veces y la lista de respaldo en papel. */
export async function DoorPhones({ eventId }: { eventId: string }) {
  const report = await getDoorReport(eventId)
  const phones = report?.phones ?? []
  const clashes = report?.clashes ?? []
  const undone = report?.undone ?? []

  return (
    <section className="pn-panel is-flush" aria-labelledby="rs-celulares">
      <div className="pn-panel-head">
        <h2 id="rs-celulares" className="pn-panel-title">Celulares en la puerta</h2>
        {/* Se abre aparte: es una hoja para imprimir, sin el menú del panel. */}
        <a href={`/panel/eventos/${eventId}/lista`} target="_blank" className="pn-link pn-small">
          Imprimir la lista
        </a>
      </div>
      {clashes.length > 0 && (
        <div className="pn-notice pn-rs-clash" role="alert">
          <strong>{plural(clashes.length, 'QR pasó de más', 'QR pasaron de más')} sin conexión</strong>
          <ul>
            {clashes.map((c) => (
              <li key={c.key}>
                {[c.holder ?? 'Sin nombre', c.sector].filter(Boolean).join(', ')}: {c.previousAt ? `${formatTime(c.previousAt)} y ` : ''}
                {formatTime(c.at)} h{c.isVoid ? ' (estaba anulado)' : c.isOld ? ' (QR viejo de una entrada que se pasó)' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {undone.length > 0 && (
        <details className="pn-rs-undone">
          <summary>{plural(undone.length, 'ingreso deshecho', 'ingresos deshechos')}</summary>
          <ul>
            {undone.map((u) => (
              <li key={u.key}>
                {u.holder ?? 'Sin nombre'}: {formatTime(u.at)} h{u.by ? `, por ${u.by}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      {phones.length === 0 ? (
        <div className="pn-empty">
          <p>Todavía no se abrió la puerta de esta fecha en ningún celular.</p>
        </div>
      ) : (
        <div className="pn-table-wrap">
          <table className="pn-table">
            <thead>
              <tr>
                <th scope="col">Celular</th>
                <th scope="col">Estado</th>
                <th scope="col" className="is-num">QR en la lista</th>
                <th scope="col" className="is-num">Ingresos</th>
              </tr>
            </thead>
            <tbody>
              {phones.map((p) => (
                <tr key={p.key}>
                  <td className="pn-rs-phone">{p.name}</td>
                  <td>
                    {p.live ? <span className="pn-chip is-ok">En línea</span> : <span className={`pn-chip ${p.pending ? 'is-warn' : ''}`}>Visto {formatMoment(p.lastSeenAt)}</span>}
                    {p.pending > 0 && <span className="pn-small pn-rs-pending">{formatCount(p.pending)} por mandar</span>}
                  </td>
                  <td className="is-num">{formatCount(p.tickets)}</td>
                  <td className="is-num">{formatCount(p.entries)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
