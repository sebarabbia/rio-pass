import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { PuntosHeader } from '../PuntosNav'
import { RulesForm } from './RulesForm'

export const metadata: Metadata = { title: 'Reglas de puntos' }

export default function RulesPage() {
  return (
    <Suspense fallback={<PanelLoading label="Cargando las reglas…" />}>
      <Rules />
    </Suspense>
  )
}

async function Rules() {
  await requireStaff('/panel/puntos/reglas')

  // Directo de la base (getPointsRules está cacheado para la web): acá se edita lo último que se guardó.
  const supabase = await createClient()
  const { data: rules, error } = await supabase
    .from('points_rules')
    .select('registro, compra, asistencia, racha_2, racha_3, racha_4, racha_5, asistencia_perfecta, qr_extra, invitado_rrpp')
    .single()

  return (
    <>
      <PuntosHeader current="reglas">
        Cuántos puntos suma cada acción, igual para todos. Con 0, esa acción no suma y no se muestra en la web.
      </PuntosHeader>
      {error ? (
        <p className="pn-error" role="alert">
          No se pudieron cargar las reglas: {error.message}
        </p>
      ) : (
        <>
          <p className="pn-notice is-info gn-narrow">Los cambios valen de ahora en más: no recalculan los puntos que ya se sumaron.</p>
          <RulesForm rules={rules} />
        </>
      )}
    </>
  )
}
