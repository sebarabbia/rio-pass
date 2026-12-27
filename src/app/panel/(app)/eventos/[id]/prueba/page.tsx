import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'
import { PanelLoading } from '../../../../_components/PanelLoading'
import '../../../../styles/prueba.css'
import { LIVE_FN, type Live } from '../live'
import { LiveNumbers } from '../LiveNumbers'
import { deleteTestEvent, resetTestEvent } from './actions'
import { EnterAs } from './EnterAs'
import { LetIn } from './LetIn'
import { QrScreen } from './QrScreen'

export const metadata: Metadata = { title: 'Prueba' }

const UUID_RE = /^[0-9a-f-]{36}$/

type Props = PageProps<'/panel/eventos/[id]/prueba'>

// Para probar la noche entera sin tocar nada real. Solo existe en la fecha de prueba.
export default function TestPage(props: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando la prueba…" />}>
      <Test {...props} />
    </Suspense>
  )
}

async function Test({ params }: Props) {
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  await requireStaff(`/panel/eventos/${id}/prueba`)

  const supabase = await createClient()
  const [{ data: event }, { data }] = await Promise.all([
    supabase.from('events').select('id, starts_at, ends_at, is_test').eq('id', id).maybeSingle(),
    supabase.rpc(LIVE_FN, { _event_id: id }),
  ])
  if (!event?.is_test) notFound()
  const live = data as Live | null
  // La venta cierra sola a las 4 horas de empezar (event_ticket_offer), y ahí el cliente ya no puede comprar.
  const saleOver = !!live && Date.parse(live.now) >= Date.parse(event.starts_at) + 4 * 60 * 60_000

  return (
    <>
      {live && (!live.live || saleOver) && (
        <p className="pn-notice">{live.live ? 'La venta ya cerró' : 'Esta noche ya pasó'}. Tocá «Volver a empezar» para usarla {live.live ? 'de nuevo' : 'hoy'}.</p>
      )}

      <section className="pn-panel pn-test-line" aria-labelledby="pr-qr">
        <h2 id="pr-qr" className="pn-panel-title">QR para escanear</h2>
        <QrScreen eventId={event.id} />
      </section>

      <section className="pn-panel" aria-labelledby="pr-entrar">
        <div className="pn-panel-head">
          <h2 id="pr-entrar" className="pn-panel-title">Entrar como</h2>
          <p className="pn-panel-note">Con otro celular o en una ventana privada</p>
        </div>
        <EnterAs />
      </section>

      <section className="pn-panel pn-test-line" aria-labelledby="pr-entren">
        <h2 id="pr-entren" className="pn-panel-title">Que entren</h2>
        <LetIn eventId={event.id} />
      </section>
      <LiveNumbers eventId={event.id} startsAt={event.starts_at} endsAt={event.ends_at} initial={live} />

      <div className="pn-actions pn-test-end">
        <ActionForm action={resetTestEvent} success="Listo, empieza de cero">
          <input type="hidden" name="id" value={event.id} />
          <ConfirmSubmit className="pn-btn is-secondary" message="¿Volver a empezar? Se borran los ingresos, las compras y los canjes de la prueba.">
            Volver a empezar
          </ConfirmSubmit>
        </ActionForm>
        <ActionForm action={deleteTestEvent} success="Prueba borrada">
          <input type="hidden" name="id" value={event.id} />
          <ConfirmSubmit className="pn-btn is-danger" message="¿Borrar la prueba? Se borran la fecha y las cuentas inventadas. No se puede deshacer.">
            Borrar la prueba
          </ConfirmSubmit>
        </ActionForm>
      </div>
    </>
  )
}
