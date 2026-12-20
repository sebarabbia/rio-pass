import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { flyerUrl } from '@/lib/events'
import { toLocalInputs } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import { revealEvent } from '../../actions'
import { DeleteEventButton } from '../../DeleteEventButton'
import { EventForm } from '../../EventForm'

export const metadata: Metadata = { title: 'Editar fecha' }

const UUID_RE = /^[0-9a-f-]{36}$/

// El encabezado de la fecha y las pestañas los pone el layout de [id].
export default function EditEventPage(props: PageProps<'/panel/eventos/[id]/editar'>) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando la fecha…" />}>
      <EditEvent {...props} />
    </Suspense>
  )
}

const DELETE_ERRORS: Record<string, string> = {
  ventas:
    'Esta fecha tiene compras online: no se puede borrar. Pasala a «Cancelada» (no se ve en la web) y devolvé las compras desde Vendidas y cortesías si hace falta. Los puntos de las entradas canjeadas vuelven solos.',
  borrar: 'No se pudo borrar la fecha. Probá pasarla a «Cancelada».',
}

async function EditEvent({ params, searchParams }: PageProps<'/panel/eventos/[id]/editar'>) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  if (!UUID_RE.test(id)) notFound()
  const deleteError = typeof query.error === 'string' ? DELETE_ERRORS[query.error] : undefined
  await requireStaff(`/panel/eventos/${id}/editar`)

  const supabase = await createClient()
  const [{ data: event }, { data: seasons }] = await Promise.all([
    supabase
      .from('events')
      .select('id, name, description, venue, starts_at, ends_at, status, flyer_path, flyer_square_path, is_locked, hint, rrpp_invite_quota, rrpp_total_cap, capacity, season_id, updated_at, secret:event_secrets(name, description, flyer_path, flyer_square_path)')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false }),
  ])
  if (!event) notFound()

  // En una fecha secreta, el formulario edita lo real (lo que está guardado aparte).
  const secret = event.is_locked ? event.secret : null
  const name = secret?.name ?? event.name
  const start = toLocalInputs(event.starts_at)

  return (
    <div className="pn-stack pn-ev-edit">
      {deleteError && (
        <p className="pn-notice" role="alert">
          {deleteError}
        </p>
      )}

      {secret && (
        <section className="pn-panel pn-ev-reveal" aria-labelledby="ev-secreta">
          <div className="pn-ev-reveal-text">
            <h2 id="ev-secreta" className="pn-panel-title">
              Fecha secreta
            </h2>
            <p className="pn-muted">
              En la web se ve como «{event.name}», con la pista. Revelala cuando quieras mostrar de qué se trata: se van a ver el
              nombre, la descripción y el flyer.
            </p>
          </div>
          <ActionForm action={revealEvent} success={`«${name}» ya se ve en la web`}>
            <input type="hidden" name="id" value={event.id} />
            <ConfirmSubmit
              className="pn-btn is-secondary"
              message={`¿Revelar «${name}»? En la web se van a ver el nombre, la descripción y el flyer guardados. Si cambiaste algo en el formulario, guardalo antes: se pierde.`}
            >
              Revelar ahora
            </ConfirmSubmit>
          </ActionForm>
        </section>
      )}

      {/* Con la key, si la fecha cambió por afuera (revelar, publicar) el formulario no guarda datos viejos. */}
      <EventForm
        key={event.updated_at}
        seasons={seasons ?? []}
        cancelHref={`/panel/eventos/${event.id}`}
        initial={{
          id: event.id,
          name,
          date: start.date,
          startTime: start.time,
          endTime: event.ends_at ? toLocalInputs(event.ends_at).time : '',
          description: secret?.description ?? event.description,
          status: event.status,
          flyerUrl: flyerUrl((secret ?? event).flyer_path),
          flyerSquareUrl: flyerUrl((secret ?? event).flyer_square_path),
          venue: event.venue,
          quota: event.rrpp_invite_quota,
          cap: event.rrpp_total_cap,
          capacity: event.capacity,
          seasonId: event.season_id,
          locked: event.is_locked,
          hint: event.hint ?? '',
        }}
      />

      <section className="pn-panel pn-ev-danger" aria-labelledby="ev-eliminar">
        <div className="pn-ev-danger-text">
          <h2 id="ev-eliminar" className="pn-panel-title">
            Eliminar fecha
          </h2>
          <p className="pn-muted">
            Se borran también todos sus QR y el registro de la puerta. A quien canjeó una entrada se le devuelven los puntos.
            Si solo querés sacarla de la web, pasala a borrador.
          </p>
        </div>
        <DeleteEventButton id={event.id} name={name} />
      </section>
    </div>
  )
}
