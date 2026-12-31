'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { askDoor, doorSession } from '@/app/panel/puerta/session'
import { formatMoney, formatTime } from '@/lib/format'
import { formatCount, formatShare } from '../../../_components/charts/format'
import { LIVE_FN, type Live } from './live'

const EVERY_MS = 4000
const TIMEOUT_MS = 5000
const OLD_MS = 10_000 // más viejo que esto ya no es "ahora"
const IDLE_EVERY_MS = 60_000 // la fecha todavía no empezó: se mira cada tanto si arrancó
const PAGE_EVERY_MS = 30_000 // cada cuánto se pueden volver a pedir las tablas de la página
const HOUR = 60 * 60_000

/** 'wait': todavía no contestó la base. 'lost': no contesta, lo que se ve es de antes. */
type State = 'wait' | 'live' | 'lost'

/**
 * La puerta en vivo: le pregunta a la base cada pocos segundos, directo desde el navegador (sin volver
 * a pedir la página). Con la pestaña oculta no pregunta, y si la base no contesta lo dice en vez de
 * mostrar números viejos como si fueran de ahora.
 * Con `tables`, la página tiene además tablas con ingresos: se vuelven a pedir si entró gente.
 */
export function LiveNumbers({ eventId, startsAt, endsAt, initial, tables = false }: { eventId: string; startsAt: string; endsAt: string | null; initial: Live | null; tables?: boolean }) {
  const router = useRouter()
  const [data, setData] = useState(initial)
  const [state, setState] = useState<State>('wait')

  useEffect(() => {
    doorSession.reset() // pudo haber ingresado otra persona en este navegador
    const start = Date.parse(startsAt)
    const close = (endsAt ? Date.parse(endsAt) : start + 10 * HOUR) + HOUR
    let wasLive = initial?.live ?? false
    let drawnInside = initial?.inside // con cuántos adentro se dibujó la página
    let drawnAt = Date.now()
    let okAt = 0
    let fails = 0
    let timer: number | undefined
    let ctrl: AbortController | null = null

    const stop = () => {
      window.clearTimeout(timer)
      ctrl?.abort()
      ctrl = null
    }
    const ask = async () => {
      stop()
      if (document.visibilityState !== 'visible') return
      const mine = new AbortController()
      ctrl = mine
      const next = await askDoor<Live>(LIVE_FN, { _event_id: eventId }, TIMEOUT_MS, mine.signal)
      if (mine.signal.aborted) return
      ctrl = null
      if (next) {
        okAt = Date.now()
        fails = 0
        setData(next)
        setState('live')
        drawnInside ??= next.inside
        const moved = tables && next.inside !== drawnInside && Date.now() - drawnAt >= PAGE_EVERY_MS
        // Arrancó o terminó: el resto de la página cambia entero.
        if (next.live !== wasLive || moved) {
          router.refresh()
          drawnInside = next.inside
          drawnAt = Date.now()
        }
        wasLive = next.live
      } else {
        fails += 1
        // Una respuesta perdida no es un corte.
        if (fails > 1 || Date.now() - okAt > OLD_MS) setState('lost')
      }
      const soon = Date.now() > start - 12 * HOUR && Date.now() < close
      if (wasLive || soon) timer = window.setTimeout(() => void ask(), wasLive ? EVERY_MS : IDLE_EVERY_MS)
    }
    const seen = () => {
      if (document.visibilityState !== 'visible') return stop()
      if (Date.now() - okAt > OLD_MS) setState((s) => (s === 'live' ? 'wait' : s))
      void ask()
    }
    const cut = () => setState('lost')
    const back = () => void ask()

    void ask()
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('offline', cut)
    window.addEventListener('online', back)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('offline', cut)
      window.removeEventListener('online', back)
    }
    // `initial` cambia al volver a dibujar la página: no tiene que cortar lo que ya está corriendo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, startsAt, endsAt, tables, router])

  if (!data?.live) return null
  const total = data.paid.total + data.free.total + data.rrpp.total
  const groups = [
    { key: 'paid', label: 'Anticipadas', ...data.paid },
    { key: 'free', label: 'Sin cargo', ...data.free },
    { key: 'rrpp', label: 'RRPP', ...data.rrpp },
  ].filter((g) => g.total > 0)

  return (
    <section className={`pn-panel pn-live is-${state}`} aria-labelledby="rs-vivo">
      <div className="pn-live-head">
        <h2 id="rs-vivo">En vivo</h2>
        <p role="status">{state === 'lost' ? `Sin conexión. Son los números de las ${formatTime(data.now)} h` : state === 'wait' ? 'Actualizando…' : ''}</p>
      </div>
      <div className="pn-live-body">
        <div className="pn-live-main">
          <p className="pn-live-inside">
            <strong>{formatCount(data.inside)}</strong> <span>adentro de {formatCount(total)}</span>
          </p>
          <p className="pn-live-rate">
            <strong>+{formatCount(data.last_10)}</strong> en 10 minutos
          </p>
        </div>
        <dl className="pn-live-groups">
          {groups.map((g) => (
            <div key={g.key}>
              <dt>{g.label}</dt>
              <dd>
                <strong>{formatCount(g.used)}</strong> / {formatCount(g.total)}
              </dd>
              <dd className="pn-live-bar" aria-label={formatShare(g.used, g.total)}>
                <span style={{ transform: `scaleX(${Math.min(1, g.used / g.total)})` }} />
              </dd>
            </div>
          ))}
          <div className="pn-live-pair">
            <div>
              <dt>Rechazados</dt>
              <dd>
                <strong>{formatCount(data.rejected)}</strong>
              </dd>
            </div>
            <div>
              <dt>Premios entregados</dt>
              <dd>
                <strong>{formatCount(data.prizes)}</strong>
              </dd>
            </div>
          </div>
          {!!data.late?.count && (
            <div>
              <dt>Multas por llegar tarde</dt>
              <dd>
                <strong>{formatMoney(data.late.total)}</strong> ({formatCount(data.late.count)})
              </dd>
            </div>
          )}
        </dl>
        <div className="pn-live-last">
          <h3>Últimas entradas</h3>
          {data.last.length === 0 ? (
            <p>Todavía no entró nadie.</p>
          ) : (
            <ol>
              {data.last.map((e) => (
                <li key={e.id}>
                  <span>{e.name}</span>
                  <time dateTime={e.at}>{formatTime(e.at)}</time>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  )
}
