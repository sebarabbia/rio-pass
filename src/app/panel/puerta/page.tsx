import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { Logo } from '@/components/Logo'
import { firstName } from '@/lib/format'
import { hasRole } from '@/lib/auth'
import { upcomingSince } from '@/lib/events'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { DoorApp } from './DoorApp'

// La puerta mantiene su color pizarra (la barra del celular), no el del panel.
export const viewport: Viewport = { themeColor: '#2b3a3f' }

export const metadata: Metadata = {
  title: { absolute: 'Puerta · Rio' },
  robots: { index: false, follow: false },
  // Instalable aparte: desde el celular de la puerta abre directo en /panel/puerta.
  manifest: '/puerta.webmanifest',
  appleWebApp: { capable: true, title: 'Rio Puerta', statusBarStyle: 'black-translucent' },
}

export default function DoorPage() {
  return (
    <Suspense
      fallback={
        <div className="door-loading">
          <Logo className="door-loading-logo" />
        </div>
      }
    >
      <Door />
    </Suspense>
  )
}

/** Cuándo se armó esta página: la puerta se da cuenta de si abrió una copia vieja. */
const serverNow = () => Date.now()

async function Door() {
  // Sin sesión va al ingreso del panel; sin rol de puerta ni de organizador, a "sin acceso".
  const user = await requireStaff('/panel/puerta', 'puerta')

  const isOrganizer = hasRole(user, 'organizador')
  const supabase = await createClient()
  let query = supabase
    .from('events')
    .select('id, name, starts_at, ends_at, venue, is_test')
    .eq('status', 'publicado')
    .gte('starts_at', upcomingSince())
    .order('starts_at', { ascending: true })
    .limit(12)
  // La cuenta de prueba ve solo la fecha de prueba, y los acreditadores solo las de verdad.
  if (!isOrganizer) query = query.eq('is_test', user.isTest)
  const { data: events, error } = await query

  // Sin la marca de la puerta (data-puerta): esta respuesta no reemplaza a la copia guardada en el celular.
  if (error) {
    return (
      <main className="door-app">
        <div className="empty">
          <p className="empty-title">No se pudo abrir la puerta</p>
          <a href="/panel/puerta" className="btn btn-primary">Probar de nuevo</a>
        </div>
      </main>
    )
  }

  return <DoorApp events={events} staffName={firstName(user.fullName)} isOrganizer={isOrganizer} builtAt={serverNow()} />
}
