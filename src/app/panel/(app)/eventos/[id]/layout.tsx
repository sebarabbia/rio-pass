import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { EventName } from '@/components/EventName'
import { LockIcon } from '@/components/SealedArt'
import { anyFlyerUrl } from '@/lib/events'
import { formatLongDay, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { EventTabs } from '../../../_components/EventTabs'
import { STATUS_CHIP, STATUS_LABEL } from '../../../_components/event-status'

const UUID_RE = /^[0-9a-f-]{36}$/

/** "Viernes 22 de enero de 2027" */
function longDay(iso: string) {
  const text = formatLongDay(iso).replace(',', '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// Encabezado común de cada fecha (flyer, día, nombre real y estado) y sus pestañas.
export default function EventLayout({ children, params }: LayoutProps<'/panel/eventos/[id]'>) {
  return (
    <>
      <Link href="/panel/eventos" className="pn-crumb">← Eventos</Link>
      <Suspense fallback={<div className="pn-event-head" aria-hidden="true" style={{ minHeight: 96 }} />}>
        <EventHead params={params} />
      </Suspense>
      {children}
    </>
  )
}

async function EventHead({ params }: { params: LayoutProps<'/panel/eventos/[id]'>['params'] }) {
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}`)

  const supabase = await createClient()
  const { data: event } = await supabase
    .from('events')
    .select('id, slug, name, starts_at, ends_at, status, flyer_path, flyer_square_path, is_locked, venue, secret:event_secrets(name, flyer_path, flyer_square_path)')
    .eq('id', id)
    .maybeSingle()
  if (!event) notFound()

  // En una fecha secreta el panel muestra lo real; la web, "Fecha secreta".
  const secret = event.is_locked ? event.secret : null
  const name = secret?.name ?? event.name
  const flyer = anyFlyerUrl(secret ?? event)

  return (
    <>
      <header className="pn-event-head">
        <div className="pn-event-flyer">
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura del flyer */}
          {flyer ? <img src={flyer} alt="" width={72} height={96} /> : <span aria-hidden="true">{name.charAt(0)}</span>}
        </div>
        <div className="pn-event-info">
          <p className="pn-event-when">
            {longDay(event.starts_at)}, {formatTime(event.starts_at)}
            {event.ends_at ? ` a ${formatTime(event.ends_at)}` : ''}
          </p>
          <h1 className="pn-event-name">
            <EventName name={name} />
          </h1>
          <div className="pn-event-meta">
            <span className={`pn-chip ${STATUS_CHIP[event.status]}`}>{STATUS_LABEL[event.status]}</span>
            {event.is_locked && (
              <span className="pn-chip is-dark">
                <LockIcon /> Secreta en la web
              </span>
            )}
            <span className="pn-muted pn-small">{event.venue}</span>
          </div>
        </div>
        <div className="pn-actions pn-event-actions">
          {event.status === 'publicado' && (
            <Link href={`/eventos/${event.slug}`} className="pn-btn is-secondary is-sm" target="_blank">
              Ver en la web
            </Link>
          )}
          <Link href="/panel/puerta" className="pn-btn is-secondary is-sm">Abrir la puerta</Link>
        </div>
      </header>
      <EventTabs id={event.id} />
    </>
  )
}
