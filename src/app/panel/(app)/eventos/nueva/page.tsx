import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { sectorSuggestions } from '@/lib/event-defaults'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../_components/PanelLoading'
import { EventForm } from '../EventForm'

export const metadata: Metadata = { title: 'Nueva fecha' }

export default function NewEventPage({ searchParams }: PageProps<'/panel/eventos/nueva'>) {
  return (
    <Suspense
      fallback={
        <>
          <PageHead back="/panel/eventos" />
          <PanelLoading label="Cargando el formulario…" />
        </>
      }
    >
      <NewEvent searchParams={searchParams} />
    </Suspense>
  )
}

function PageHead({ back }: { back: string }) {
  return (
    <>
      <Link href={back} className="pn-crumb">
        ← Eventos
      </Link>
      <header className="pn-head">
        <h1 className="pn-title">Nueva fecha</h1>
      </header>
    </>
  )
}

async function NewEvent({ searchParams }: { searchParams: PageProps<'/panel/eventos/nueva'>['searchParams'] }) {
  const [query] = await Promise.all([searchParams, requireStaff('/panel/eventos/nueva')])

  const supabase = await createClient()
  const [{ data }, { data: used }] = await Promise.all([
    supabase.from('seasons').select('id, name, is_current').order('starts_on', { ascending: false }),
    // Tickets de las últimas fechas, para ofrecerlos con un toque.
    supabase.from('ticket_types').select('name').eq('kind', 'venta').order('created_at', { ascending: false }).limit(200),
  ])
  const seasons = data ?? []

  // Se abre con la temporada que se estaba mirando en la lista (o la actual).
  const wanted = typeof query.temporada === 'string' ? query.temporada : ''
  const fromList = wanted === 'sin' ? '' : seasons.find((s) => s.id === wanted)?.id
  const seasonId = fromList ?? seasons.find((s) => s.is_current)?.id ?? ''
  // Volver (o cancelar) lleva a la misma temporada de la lista.
  const back = fromList !== undefined ? `/panel/eventos?temporada=${wanted}` : '/panel/eventos'

  return (
    <>
      <PageHead back={back} />
      <EventForm
        seasons={seasons}
        defaultSeasonId={seasonId}
        sectorOptions={sectorSuggestions((used ?? []).map((t) => t.name))}
        cancelHref={back}
      />
    </>
  )
}
