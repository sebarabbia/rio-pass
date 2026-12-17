import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getCurrentUser } from '@/lib/auth'
import { panelAccess, panelHome } from '@/lib/panel'

// /panel a secas: cada cuenta va a su parte (eventos, la puerta o "sin acceso").
export default function PanelIndex() {
  return (
    <Suspense fallback={null}>
      <Route />
    </Suspense>
  )
}

async function Route(): Promise<never> {
  const user = await getCurrentUser()
  redirect(user ? panelHome(panelAccess(user)) : '/panel/ingresar')
}
