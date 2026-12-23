import { connection } from 'next/server'
import { Suspense } from 'react'
import { upcomingSince } from '@/lib/events'

/** Lo que solo tiene sentido si la fecha no pasó (contador, compartir, cómo llegar). */
export function IfUpcoming({ startsAt, children }: { startsAt: string; children: React.ReactNode }) {
  return (
    <Suspense fallback={children}>
      <Upcoming startsAt={startsAt}>{children}</Upcoming>
    </Suspense>
  )
}

async function Upcoming({ startsAt, children }: { startsAt: string; children: React.ReactNode }) {
  await connection() // mira la hora: tiene que correr en cada visita
  return Date.parse(startsAt) < Date.parse(upcomingSince()) ? null : children
}
