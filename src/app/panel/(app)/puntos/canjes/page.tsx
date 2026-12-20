import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { PanelLoading } from '@/app/panel/_components/PanelLoading'
import { requireStaff } from '@/lib/panel'
import { REDEMPTION_STATUS_LABEL, type RedemptionStatus } from '@/lib/rewards-shared'
import { LinkSwitch, PuntosHeader } from '../PuntosNav'
import { getRedemptions } from './data'
import { RedemptionsTable } from './RedemptionsTable'

export const metadata: Metadata = { title: 'Canjes' }

const PATH = '/panel/puntos/canjes'
const STATUSES: RedemptionStatus[] = ['pendiente', 'entregado', 'usado', 'cancelado']

// Es lo mismo que PageProps<'/panel/puntos/canjes'>, sin depender de los tipos que genera Next.
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default function RedemptionsPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<PanelLoading label="Cargando los canjes…" />}>
      <Redemptions searchParams={searchParams} />
    </Suspense>
  )
}

async function Redemptions({ searchParams }: { searchParams: Props['searchParams'] }) {
  await requireStaff(PATH)
  const { estado } = await searchParams
  const status = STATUSES.find((s) => s === estado)
  const { rows, total, error } = await getRedemptions({ status })

  return (
    <>
      <PuntosHeader current="canjes">
        Cada premio canjeado y qué pasó con él. Cancelar un canje que no se usó devuelve los puntos y anula su QR.
      </PuntosHeader>

      <LinkSwitch
        label="Estado"
        items={[
          { key: 'todos', href: PATH, label: 'Todos', current: !status },
          ...STATUSES.map((s) => ({ key: s, href: `${PATH}?estado=${s}`, label: REDEMPTION_STATUS_LABEL[s], current: s === status })),
        ]}
      />

      {error && (
        <p className="pn-error" role="alert">
          No se pudieron cargar los canjes: {error}
        </p>
      )}

      {!error && (
        <section className="pn-panel is-flush" aria-labelledby="h-canjes">
          <div className="pn-panel-head">
            <h2 id="h-canjes" className="pn-panel-title">
              Canjes
            </h2>
            {rows.length > 0 && (
              <p className="pn-panel-note">
                {total > rows.length
                  ? `Los ${rows.length} más recientes de ${total.toLocaleString('es-AR')}`
                  : `${total} ${total === 1 ? 'canje' : 'canjes'}`}
              </p>
            )}
          </div>
          {rows.length > 0 ? (
            <RedemptionsTable rows={rows} personHref={(userId) => `/panel/puntos/${userId}`} />
          ) : status ? (
            <div className="pn-empty">
              <p>No hay canjes con el estado “{REDEMPTION_STATUS_LABEL[status]}”.</p>
              <Link href={PATH} className="pn-btn is-secondary gn-tap">
                Ver todos
              </Link>
            </div>
          ) : (
            <div className="pn-empty">
              <p>Todavía nadie canjeó un premio. Cuando pase, aparece acá con su estado.</p>
              <Link href="/panel/puntos/premios" className="pn-btn is-secondary gn-tap">
                Ver los premios
              </Link>
            </div>
          )}
        </section>
      )}
    </>
  )
}
