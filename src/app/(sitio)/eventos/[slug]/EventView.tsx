import Link from 'next/link'
import { Countdown } from '@/components/Countdown'
import { Logo } from '@/components/Logo'
import { SealedArt } from '@/components/SealedArt'
import { ShareEvent } from '@/components/ShareEvent'
import { formatShortDay, formatTime, TIME_ZONE } from '@/lib/format'
import type { PublicEvent } from '@/lib/events'

// Presentación de la página de una fecha: solo recibe datos (los busca page.tsx).

const whenFormat = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** "Viernes 22 de Enero 2027 - 23:30 hrs." (hora argentina) */
function formatEventWhen(iso: string) {
  const parts = Object.fromEntries(whenFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]))
  const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
  return `${capital(parts.weekday)} ${parts.day} de ${capital(parts.month)} ${parts.year} - ${formatTime(iso)} hrs.`
}

function mapsUrl(venue: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, Paraná, Entre Ríos`)}`
}

type Props = {
  event: PublicEvent
  /** URL del flyer original y del cuadrado (null si no hay). */
  flyer: string | null
  flyerSquare: string | null
  shareUrl: string
  /** Desde cuántos QR se muestra el contador. */
  goingMin: number
  tickets: React.ReactNode
  howTo: React.ReactNode
}

/** Como una ticketera: flyer cuadrado, nombre, fecha, lugar y entradas. Lo demás va después. */
export function EventView({ event, flyer, flyerSquare, shareUrl, goingMin, tickets, howTo }: Props) {
  return (
    <article className="ev">
      <Flyer event={event} flyer={flyer} flyerSquare={flyerSquare} />

      <div className="ev-body">
        <header className="ev-head">
          <h1 className="ev-title">{event.name}</h1>
          <p className="ev-when">
            <time dateTime={event.starts_at}>{formatEventWhen(event.starts_at)}</time>
          </p>
          <p>
            <a href={mapsUrl(event.venue)} target="_blank" rel="noopener noreferrer" className="ev-venue">
              <PinIcon />
              <span>{event.venue}</span>
            </a>
          </p>
          {event.is_locked && event.hint && (
            <p className="ev-hint">
              <span>Pista</span> {event.hint}
            </p>
          )}
        </header>

        {/* El ancla queda afuera del contenido que se carga aparte: existe desde el principio. */}
        <div id="entradas" className="ev-tickets">
          {tickets}
        </div>

        <div className="ev-more">
          {event.is_locked && <p className="ev-text">De qué se trata lo revelamos más cerca de la fecha. El QR ya lo podés tener.</p>}
          {event.description && <p className="ev-text">{event.description}</p>}
          {event.ends_at && (
            <p className="muted">
              Desde las {formatTime(event.starts_at)} hasta las {formatTime(event.ends_at)} h.
            </p>
          )}

          <div className="ev-actions">
            <ShareEvent
              url={shareUrl}
              title={`${event.name} · Rio`}
              text={`${event.name} en Rio, ${formatShortDay(event.starts_at)} ${formatTime(event.starts_at)} h`}
            />
            <a href={mapsUrl(event.venue)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
              Cómo llegar
            </a>
          </div>

          <p className="ev-going">
            <Countdown startsAt={event.starts_at} className="ev-countdown" />
            {event.going >= goingMin && <span>{event.going} personas ya tienen su QR</span>}
          </p>

          {howTo}

          <Link href="/#eventos" className="ev-back">
            Ver todas las fechas
          </Link>
        </div>
      </div>
    </article>
  )
}

function Flyer({ event, flyer, flyerSquare }: Pick<Props, 'event' | 'flyer' | 'flyerSquare'>) {
  const image = flyerSquare ?? flyer
  if (event.is_locked || !image) {
    return (
      <figure className="ev-flyer">
        {event.is_locked ? (
          <SealedArt />
        ) : (
          <span className="ev-flyer-empty">
            <Logo title="" />
          </span>
        )}
      </figure>
    )
  }
  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- flyers ya optimizados en Storage; es la imagen principal
    <img src={image} alt={`Flyer de ${event.name}`} className={flyerSquare ? undefined : 'is-cropped'} fetchPriority="high" />
  )
  return (
    <figure className="ev-flyer">
      {/* Lo que se ve es el cuadrado (o el original recortado): el original entero se abre aparte. */}
      {flyer ? (
        <a href={flyer} target="_blank" rel="noopener noreferrer">
          {img}
          <span className="ev-flyer-open">Ver completo</span>
        </a>
      ) : (
        img
      )}
    </figure>
  )
}

/** Mientras llegan los datos: el mismo armado, para que la página no salte. */
export function EventSkeleton() {
  return (
    <article className="ev" aria-busy="true">
      <div className="ev-flyer" />
      <div className="ev-body">
        <p className="ev-head muted" role="status">
          Cargando evento…
        </p>
      </div>
    </article>
  )
}

export function TicketsLoading() {
  return (
    <section className="tk is-loading" aria-busy="true">
      <h2 className="tk-title">Entradas</h2>
      <p className="tk-small" role="status">
        Cargando entradas…
      </p>
    </section>
  )
}

/** En el lugar de la tabla cuando no hay nada para vender. */
export function NoTickets({ past, sectors }: { past: boolean; sectors: string[] }) {
  return (
    <section className="tk" aria-labelledby="tk-title">
      <h2 id="tk-title" className="tk-title">
        {past ? 'Esta fecha ya pasó' : 'Las entradas todavía no están a la venta'}
      </h2>
      {past ? (
        <p>
          <Link href="/#eventos">Mirá las próximas fechas</Link>
        </p>
      ) : (
        <>
          <p>Pedile tu QR sin cargo a uno de nuestros RRPP: son limitados y te llega por WhatsApp.</p>
          {sectors.length > 0 && <p className="tk-small">Sectores: {sectors.join(' · ')}</p>}
        </>
      )}
    </section>
  )
}

export function HowToEnter({ onSale }: { onSale: boolean }) {
  return (
    <section className="ev-steps" aria-labelledby="como-entro">
      <h2 id="como-entro">Cómo entro</h2>
      <ol>
        <li>
          {onSale
            ? 'Comprá tu entrada acá arriba o pedile tu QR sin cargo a uno de nuestros RRPP (son limitados).'
            : 'Pedile tu QR sin cargo a uno de nuestros RRPP. Son limitados.'}
        </li>
        <li>
          Tu QR queda en <Link href="/cuenta">Mi cuenta</Link>
          {onSale ? '' : ' y te llega por WhatsApp'}.
        </li>
        <li>Mostralo en la puerta. Sacale una captura antes: en la playa a veces no hay señal.</li>
      </ol>
    </section>
  )
}

function PinIcon() {
  return (
    <svg viewBox="0 0 16 20" width="14" height="18" aria-hidden="true" focusable="false">
      <path d="M8 1.2A6.6 6.6 0 0 0 1.4 7.8C1.4 12.6 8 18.8 8 18.8s6.6-6.2 6.6-11A6.6 6.6 0 0 0 8 1.2Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="8" cy="7.8" r="2.3" fill="currentColor" />
    </svg>
  )
}
