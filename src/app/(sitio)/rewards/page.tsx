import type { Metadata } from 'next'
import { Link } from '@/components/Link'
import { Suspense } from 'react'
import { Logo } from '@/components/Logo'
import { RewardBalance } from '@/components/RewardBalance'
import { RewardCatalog, RewardCatalogSkeleton } from '@/components/RewardCatalog'
import { RewardEarn } from '@/components/RewardEarn'
import { RewardRanking } from '@/components/RewardRanking'
import { RiverLine } from '@/components/RiverLine'
import { hasRole } from '@/lib/auth'
import { getCatalog, getPointsRules, getRanking } from '@/lib/rewards'
import { earnRules, type RankingRow } from '@/lib/rewards-shared'
import { getEntryOptions, loadMe } from './data'

export const metadata: Metadata = {
  title: 'RIO REWARDS',
  description: 'Sumá puntos con cada entrada y cada noche en Rio, y canjealos por premios.',
}

// Los títulos y las anclas van en la parte fija: #premios, #ranking y #sumar existen desde el
// primer momento, y cada sección carga lo suyo por separado. Cada una tiene su propio fondo (hueso,
// noche, arena), de borde a borde: es lo que marca dónde termina una y empieza la otra.
export default function RewardsPage() {
  return (
    <div className="rw-page">
      <header className="rw-hero">
        <Logo className="rw-hero-mark" title="" />
        <div className="rw-head">
          <h1 className="page-title">
            Sumá puntos para <em>RIO REWARDS</em>
          </h1>
          <p className="rw-lead">Cada entrada y cada noche suman. Los puntos se canjean por premios.</p>
        </div>
        <Suspense fallback={<div className="rw-balance is-loading" role="status">Cargando tus puntos…</div>}>
          <Balance />
        </Suspense>
        <RiverLine className="rw-hero-river" />
      </header>

      <nav className="subnav rw-subnav" aria-label="Secciones de RIO REWARDS">
        <a href="#premios" className="subnav-link">Premios</a>
        <a href="#ranking" className="subnav-link">Ranking</a>
        <a href="#sumar" className="subnav-link">Cómo sumar</a>
      </nav>

      <section id="premios" className="rw-section is-bone" aria-labelledby="premios-title">
        <h2 id="premios-title" className="rw-title">Premios</h2>
        <Suspense fallback={<RewardCatalogSkeleton />}>
          <Catalog />
        </Suspense>
      </section>

      <section id="ranking" className="rw-section is-night" aria-labelledby="ranking-title">
        <h2 id="ranking-title" className="rw-title">
          Ranking de la <em>temporada</em>
        </h2>
        <Suspense fallback={<p className="muted rw-ranking-wait" role="status">Cargando el ranking…</p>}>
          <Ranking />
        </Suspense>
      </section>

      <section id="sumar" className="rw-section is-sand" aria-labelledby="sumar-title">
        <h2 id="sumar-title" className="rw-title">Cómo sumar</h2>
        <Suspense fallback={<p className="muted" role="status">Cargando…</p>}>
          <Earn />
        </Suspense>
        <p className="rw-fine">Los puntos no vencen. Canjear un premio no te baja en el ranking.</p>
      </section>
    </div>
  )
}

async function Balance() {
  const { me } = await loadMe()
  if (me) return <RewardBalance me={me} />
  return (
    <div className="rw-balance">
      <Logo className="rw-balance-logo" title="" />
      <p className="rw-balance-note">Ingresá para ver tus puntos, tu puesto y canjear premios.</p>
      <div className="rw-balance-actions">
        <Link href="/ingresar?next=%2Frewards" className="btn btn-primary">Ingresar</Link>
        <Link href="/registro?next=%2Frewards" className="btn btn-secondary">Crear cuenta</Link>
      </div>
    </div>
  )
}

async function Catalog() {
  const { user, me } = await loadMe()
  const [rewards, entryEvents] = await Promise.all([getCatalog(), user ? getEntryOptions(user.id) : []])
  return <RewardCatalog rewards={rewards} balance={me?.balance ?? null} entryEvents={entryEvents} />
}

async function Ranking() {
  const [{ user, me }, rows] = await Promise.all([loadMe(), getRanking()])
  // Quien quedó más abajo de lo que trae la consulta igual ve su fila.
  const mine: RankingRow | null =
    user && me?.position && !me.staff && !rows.some((r) => r.is_me)
      ? { pos: me.position, name: user.fullName || 'Vos', points: me.season_points, attendances: me.attendances, is_me: true }
      : null
  return <RewardRanking rows={rows} mine={mine} />
}

async function Earn() {
  const [{ user }, rules] = await Promise.all([loadMe(), getPointsRules()])
  return <RewardEarn rules={earnRules(rules, { rrpp: hasRole(user, 'rrpp') })} />
}
