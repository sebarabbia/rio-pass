import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { Countdown } from '@/components/Countdown'
import { EventName } from '@/components/EventName'
import { Logo } from '@/components/Logo'
import { Marquee } from '@/components/Marquee'
import { RankingList } from '@/components/RankingList'
import { RewardEarn } from '@/components/RewardEarn'
import { RiverLine } from '@/components/RiverLine'
import { SealedArt } from '@/components/SealedArt'
import { getCurrentUser } from '@/lib/auth'
import { anyFlyerUrl, getTestEvent, getUpcomingEvents, GOING_MIN, type PublicEvent } from '@/lib/events'
import { dateParts, firstName, formatLongNight, formatShortNight, formatTime } from '@/lib/format'
import { getPointsRules, getPublicPodium } from '@/lib/rewards'
import { earnRules } from '@/lib/rewards-shared'
import { getTicketOffer } from '@/lib/sales'

export default function HomePage() {
  return (
    <>
      <Suspense fallback={<HeroShell />}>
        <Hero />
      </Suspense>

      <Suspense fallback={null}>
        <DatesMarquee />
      </Suspense>

      <section id="eventos" className="agenda" aria-labelledby="eventos-title">
        <header className="section-head reveal">
          <p className="eyebrow">Agenda</p>
          <h2 id="eventos-title" className="section-display">
            Próximas <em>fechas</em>
          </h2>
        </header>
        <Suspense fallback={<AgendaSkeleton />}>
          <Agenda />
        </Suspense>
        <Suspense fallback={null}>
          <TestAgenda />
        </Suspense>
      </section>

      <Suspense fallback={null}>
        <RewardsTeaser />
      </Suspense>
    </>
  )
}

// ---------------------------------------------------------------- Primera pantalla

/** Titular de la marca + la próxima fecha como afiche. Los eventos vienen cacheados. */
async function Hero() {
  const events = await getUpcomingEvents()
  const next = events[0]
  return (
    <section className={`hero2${next ? '' : ' is-solo'}`}>
      <Logo className="hero2-watermark" title="" />
      <div className="hero2-copy">
        <p className="eyebrow hero2-in" style={{ '--i': 0 } as React.CSSProperties}>Temporada de verano · Paraná</p>
        <h1 className="hero2-title hero2-in" style={{ '--i': 1 } as React.CSSProperties}>
          Los viernes son más lindos en <em>Rio</em>.
        </h1>
        <div className="hero2-in" style={{ '--i': 2 } as React.CSSProperties}>
          <Suspense fallback={<div className="hero-actions is-placeholder" aria-hidden="true" />}>
            <HeroActions next={next} />
          </Suspense>
        </div>
      </div>
      {next && <NextPoster event={next} />}
      <Suspense fallback={null}>
        <TestPoster />
      </Suspense>
      <RiverLine className="hero2-river" />
    </section>
  )
}

function HeroShell() {
  return (
    <section className="hero2 is-solo" aria-busy="true">
      <div className="hero2-copy">
        <p className="eyebrow">Temporada de verano · Paraná</p>
        <h1 className="hero2-title">
          Los viernes son más lindos en <em>Rio</em>.
        </h1>
      </div>
    </section>
  )
}

/** La próxima fecha como afiche impreso (marco de papel y epígrafe), apenas inclinado. */
function NextPoster({ event, test = false }: { event: PublicEvent; test?: boolean }) {
  const flyer = anyFlyerUrl(event)
  const { day, month, weekday } = dateParts(event.starts_at)
  return (
    <Link href={`/eventos/${event.slug}`} className={`poster hero2-in${test ? ' is-test' : ''}`} style={{ '--i': 2 } as React.CSSProperties}>
      <span className="poster-paper">
        <span className="poster-image">
          {event.is_locked ? (
            <SealedArt />
          ) : flyer ? (
            // eslint-disable-next-line @next/next/no-img-element -- flyer ya optimizado en Storage; es la imagen principal
            <img src={flyer} alt={`Flyer de ${event.name}`} fetchPriority="high" />
          ) : (
            <span className="poster-empty"><Logo title="" /></span>
          )}
        </span>
        <span className="poster-caption">
          <span className="poster-label">{test ? 'Prueba' : 'Próxima fecha'}</span>
          <span className="poster-date">
            <span className="poster-day">{day}</span>
            <span className="poster-month">
              {weekday} · {month}
              <br />
              {formatTime(event.starts_at)} h
            </span>
          </span>
          <span className="poster-name"><EventName name={event.name} /></span>
          {event.is_locked && event.hint && <span className="poster-hint">Pista: {event.hint}</span>}
          <span className="poster-foot">
            <Countdown startsAt={event.starts_at} className="poster-countdown" />
            {event.going >= GOING_MIN && <span className="poster-going">🔥 {event.going} ya tienen su QR</span>}
          </span>
        </span>
      </span>
    </Link>
  )
}

/** Lo primero es la próxima fecha. Con sesión, además, sus QR a mano. */
async function HeroActions({ next: upcoming }: { next?: PublicEvent }) {
  const [user, upcomingOnSale] = await Promise.all([getCurrentUser(), upcoming ? isOnSale(upcoming.id) : false])
  const test = user?.isTest ? await getTestEvent() : null
  const next = test ?? upcoming
  const onSale = test ? await isOnSale(test.id) : upcomingOnSale
  const name = user && firstName(user.fullName)
  return (
    <>
      <p className="hero2-sub">
        {name && `Hola, ${name}. `}
        {onSale ? (test ? 'Comprá tu entrada: no se cobra nada.' : 'Comprá tu entrada y te llega el QR por mail.') : next && `La próxima es el ${formatLongNight(next.starts_at).replace(/ de \d{4}$/, '').toLowerCase()}.`}
      </p>
      <div className="hero-actions">
        {next && (
          <Link href={`/eventos/${next.slug}`} eager className="btn btn-primary">
            {onSale ? 'Comprar entradas' : 'Ver la próxima fecha'}
          </Link>
        )}
        {user ? (
          <Link href="/cuenta" className="btn btn-secondary">Mis entradas</Link>
        ) : (
          <Link href="#eventos" className="btn btn-secondary">Fechas</Link>
        )}
      </div>
    </>
  )
}

/** Si no se puede saber, no se promete la venta: la página de la fecha lo muestra igual. */
async function isOnSale(eventId: string) {
  try {
    return (await getTicketOffer(eventId)).some((o) => o.on_sale && o.available !== 0)
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- Agenda

async function DatesMarquee() {
  const events = await getUpcomingEvents()
  return <Marquee items={events.map((e) => `${formatShortNight(e.starts_at)} — ${e.name}`)} />
}

async function Agenda() {
  const events = await getUpcomingEvents()
  if (events.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">Pronto anunciamos nuevas fechas</p>
        <p>Creá tu cuenta y enterate primero.</p>
      </div>
    )
  }
  return <EventList events={events} />
}

function EventList({ events }: { events: PublicEvent[] }) {
  // Si todas son en el mismo lugar, se dice una sola vez.
  const sameVenue = events.every((e) => e.venue === events[0].venue)
  return (
    <>
      {sameVenue && <p className="agenda-venue">{events[0].venue}</p>}
      <ol className="agenda-list">
        {events.map((event, i) => {
          const flyer = anyFlyerUrl(event)
          const { day, month, weekday } = dateParts(event.starts_at)
          return (
            <li key={event.id} className="reveal">
              <Link href={`/eventos/${event.slug}`} className={`agenda-row${event.is_locked ? ' is-locked' : ''}`}>
                <span className="agenda-index">{String(i + 1).padStart(2, '0')}</span>
                <span className="agenda-date" aria-label={`${weekday} ${day} de ${month}`}>
                  <span className="agenda-day">{day}</span>
                  <span className="agenda-month">
                    {month}
                    <br />
                    {weekday}
                  </span>
                </span>
                <span className="agenda-main">
                  <span className="agenda-name"><EventName name={event.name} /></span>
                  {event.is_locked && event.hint && <span className="agenda-hint">Pista: {event.hint}</span>}
                  <span className="agenda-meta">
                    {formatTime(event.starts_at)} h{sameVenue ? '' : ` · ${event.venue}`}
                  </span>
                  {event.going >= GOING_MIN && <span className="event-going">🔥 {event.going} ya tienen su QR</span>}
                </span>
                <span className="agenda-thumb">
                  {event.is_locked ? (
                    <SealedArt compact />
                  ) : flyer ? (
                    // eslint-disable-next-line @next/next/no-img-element -- miniatura del flyer
                    <img src={flyer} alt="" loading="lazy" />
                  ) : (
                    <Logo title="" />
                  )}
                </span>
                <span className="agenda-arrow" aria-hidden="true">→</span>
              </Link>
            </li>
          )
        })}
      </ol>
    </>
  )
}

// ---------------------------------------------------------------- Cuentas de prueba

// La portada es la misma copia guardada para todos. A una cuenta de prueba se le suma la fecha de prueba,
// en un pedazo aparte que para cualquier otra persona viene vacío, y recién ahí se tapan las reales.
const ONLY_TEST = `
.hero2:has(> .is-test) > .poster:not(.is-test),
.marquee:has(~ .agenda > .is-test),
.agenda:has(> .is-test) > :not(.section-head, .is-test) { display: none; }`

async function getMyTestEvent() {
  const user = await getCurrentUser()
  return user?.isTest ? getTestEvent() : null
}

async function TestPoster() {
  const event = await getMyTestEvent()
  return event && <NextPoster event={event} test />
}

async function TestAgenda() {
  const event = await getMyTestEvent()
  return (
    event && (
      <div className="is-test">
        <style>{ONLY_TEST}</style>
        <EventList events={[event]} />
      </div>
    )
  )
}

function AgendaSkeleton() {
  return (
    <ol className="agenda-list" aria-hidden="true">
      {[0, 1].map((i) => (
        <li key={i}>
          <span className="agenda-row is-skeleton">
            <span className="agenda-index">&nbsp;</span>
            <span className="agenda-date"><span className="agenda-day">&nbsp;</span></span>
            <span className="agenda-main"><span className="agenda-name">&nbsp;</span></span>
            <span className="agenda-thumb" />
          </span>
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------- RIO REWARDS

/** Banda clara (corta el ritmo oscuro): qué es RIO REWARDS y cómo viene el ranking. */
async function RewardsTeaser() {
  const [{ season, rows }, rules] = await Promise.all([getPublicPodium(), getPointsRules()])
  return (
    <section className="band-light" aria-labelledby="rewards-title">
      <div className="band-light-inner">
        <div className="band-light-copy reveal">
          <p className="eyebrow">{season ? `Puntos y premios · ${season}` : 'Puntos y premios'}</p>
          <h2 id="rewards-title" className="section-display">
            Sumá puntos para <em>RIO REWARDS</em>.
          </h2>
          <p className="band-light-text">
            Cada noche que venís y cada entrada que comprás suman puntos. Los canjeás por premios: una cerveza, merch de Rio o una
            entrada sin cargo.
          </p>
          <Link href="/rewards" className="btn btn-ink">Ver los premios</Link>
        </div>
        <div className="band-light-side reveal">
          {/* Antes de que haya ranking, se muestra cuánto suma cada cosa. */}
          {rows.length > 0 ? <RankingList rows={rows} compact /> : <RewardEarn rules={earnRules(rules).slice(0, 3)} />}
        </div>
      </div>
    </section>
  )
}
