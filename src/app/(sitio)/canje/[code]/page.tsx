import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, Suspense } from 'react'
import { Logo } from '@/components/Logo'
import { PageLoading } from '@/components/PageStates'
import { formatShortDay, formatTime } from '@/lib/format'
import { getRedemptionByCode } from '@/lib/rewards'
import { formatWindow } from '@/lib/rewards-shared'
import { canjeUrl, getOrigin, qrSvg } from '@/lib/site'

const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/

// Se usa en la metadata y en la página: una sola consulta por request.
const getRedemption = cache(async (code: string) => (CODE_RE.test(code) ? getRedemptionByCode(code) : null))
type Redemption = NonNullable<Awaited<ReturnType<typeof getRedemption>>>

export async function generateMetadata({ params }: PageProps<'/canje/[code]'>): Promise<Metadata> {
  const { code } = await params
  const redemption = await getRedemption(code)
  const robots = { index: false, follow: false }
  if (!redemption) return { title: 'Canje no encontrado', robots }
  const title = `${redemption.name} · RIO REWARDS`
  const description = redemption.kind === 'retiro' ? 'Mostrá este QR en la puerta de Rio para retirar el premio.' : 'Premio de RIO REWARDS.'
  return { title, description, robots, openGraph: { title, description }, twitter: { title, description } }
}

export default function RedemptionPage({ params }: PageProps<'/canje/[code]'>) {
  return (
    <Suspense fallback={<PageLoading label="Cargando tu canje…" />}>
      <RedemptionDetail params={params} />
    </Suspense>
  )
}

async function RedemptionDetail({ params }: { params: PageProps<'/canje/[code]'>['params'] }) {
  const { code } = await params
  const redemption = await getRedemption(code)
  if (!redemption) return <RedemptionMissing />
  // Solo los premios de retiro se muestran en la puerta: el resto se usa en otro lado.
  if (redemption.kind !== 'retiro') return <UsedElsewhere redemption={redemption} />

  const svg = await qrSvg(canjeUrl(await getOrigin(), code))
  const valid = redemption.status === 'pendiente'
  const window = formatWindow(redemption.window_start, redemption.window_end)

  return (
    <div className="page ticket-page">
      <article className={`ticket${valid ? '' : ' is-invalid'}`}>
        <div className="ticket-top">
          <div className="ticket-brand">
            <Logo className="ticket-logo" title="Rio" />
            <span className="ticket-kind">RIO REWARDS</span>
          </div>
          <h1 className="ticket-event">{redemption.name}</h1>
          <dl className="ticket-meta">
            <div>
              <dt>Se retira</dt>
              <dd>En la puerta</dd>
            </div>
            <div>
              <dt>Horario</dt>
              <dd>{window ? `De ${window}` : 'Toda la noche'}</dd>
            </div>
          </dl>
        </div>
        <div className="ticket-perf" aria-hidden="true" />
        <div className="ticket-bottom">
          {!valid && (
            <p className="ticket-banner" role="alert">
              {closedText(redemption)}
            </p>
          )}
          <div className="ticket-qr" role="img" aria-label="Código QR para retirar el premio" dangerouslySetInnerHTML={{ __html: svg }} />
          {redemption.holder && <p className="ticket-holder">{redemption.holder}</p>}
          {valid && <p className="ticket-sector">Mostralo en la puerta</p>}
        </div>
      </article>

      {valid && (
        <div className="ticket-tips">
          <p>
            <strong>Mostralo en la puerta la noche del evento{window ? `, de ${window}` : ''}.</strong> Ahí te damos el premio o el
            ticket para pedirlo en la barra.
          </p>
          <p className="muted">Sacale una captura por si no hay señal. Sirve una sola vez: no se lo pases a nadie.</p>
        </div>
      )}

      <Link href="/rewards" className="btn btn-secondary btn-block">Ver más premios</Link>
    </div>
  )
}

function closedText({ status, delivered_at }: Redemption) {
  if (status === 'entregado') {
    return delivered_at
      ? `Este premio ya se entregó: ${formatShortDay(delivered_at)}, ${formatTime(delivered_at)} h.`
      : 'Este premio ya se entregó.'
  }
  if (status === 'cancelado') return 'Este canje se canceló y ya no sirve para retirar el premio.'
  return 'Este canje ya se usó.'
}

const ACCOUNT = { href: '/cuenta#canjes', label: 'Ir a Mi cuenta' }
const DATES = { href: '/#eventos', label: 'Ver las fechas' }

/** Descuentos, entradas y cajas no se retiran en la puerta: se explica dónde se usan. */
function UsedElsewhere({ redemption }: { redemption: Redemption }) {
  const { text, link } = whereToUse(redemption)
  return (
    <div className="page center">
      <p className="kicker">RIO REWARDS</p>
      <h1 className="page-title">{redemption.name}</h1>
      <p className="muted">{text}</p>
      <Link href={link.href} className="btn btn-primary">{link.label}</Link>
    </div>
  )
}

function whereToUse({ kind, status }: Redemption) {
  if (status === 'cancelado') return { text: 'Este canje se canceló y ya no se puede usar.', link: { href: '/rewards', label: 'Ver premios' } }
  if (kind === 'descuento') {
    return status === 'pendiente'
      ? { text: 'No se muestra en la puerta: se aplica al comprar tu entrada en la web, antes de pagar.', link: DATES }
      : { text: 'Este descuento ya se usó en una compra.', link: DATES }
  }
  if (kind === 'entrada') {
    return status === 'pendiente'
      ? { text: 'Falta elegir la fecha. Se elige en Mi cuenta, y ahí aparece el QR para entrar.', link: ACCOUNT }
      : { text: 'La fecha ya está elegida. Para entrar, mostrá el QR de ingreso que está en Mi cuenta.', link: ACCOUNT }
  }
  return { text: 'Esta caja ya se abrió. El premio que tocó está en Mi cuenta.', link: ACCOUNT }
}

/** Link roto o incompleto: se explica qué hacer en vez de un 404 genérico. */
function RedemptionMissing() {
  return (
    <div className="page center">
      <p className="kicker">Canje no encontrado</p>
      <h1 className="page-title">Este canje no existe</h1>
      <p className="muted">Puede que el link esté incompleto. Si el premio es tuyo, el QR está en Mi cuenta.</p>
      <Link href="/cuenta" className="btn btn-primary">Ir a Mi cuenta</Link>
    </div>
  )
}
