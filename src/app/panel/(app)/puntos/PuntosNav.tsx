import Link from 'next/link'
import type { League } from '@/lib/ranking'

// Piezas comunes de Puntos: encabezado, pestañas (Ranking / Premios) y los
// selectores de temporada y liga, que son links (?temporada=, ?liga=rrpp).

export type SeasonOption = { id: string; name: string; is_current: boolean }

/** La temporada pedida por URL; si no, la actual; si no, la más nueva. */
export function pickSeason(seasons: SeasonOption[] | null, wanted: unknown) {
  return seasons?.find((s) => s.id === wanted) ?? seasons?.find((s) => s.is_current) ?? seasons?.[0]
}

/** "2027" -> "Temporada 2027"; un nombre con texto ("Verano 2027") queda igual. */
export function seasonLabel(name: string) {
  return /^\d{4}$/.test(name.trim()) ? `Temporada ${name.trim()}` : name
}

/** Link dentro de Puntos que conserva la temporada (si no es la actual) y la liga. */
export function puntosHref(path: string, season: SeasonOption | undefined, league: League) {
  const q = new URLSearchParams()
  if (season && !season.is_current) q.set('temporada', season.id)
  if (league === 'rrpp') q.set('liga', 'rrpp')
  const qs = q.toString()
  return qs ? `${path}?${qs}` : path
}

export function PuntosHead() {
  return (
    <header className="pn-head">
      <div className="pn-stack gn-head-text">
        <h1 className="pn-title">Puntos</h1>
        <p className="pn-sub">
          Cada ingreso validado en la puerta suma los puntos del evento (10 por defecto; se cambia al editar cada fecha).
          Tocá a alguien para ver sus movimientos o cargarle un bonus o un ajuste.
        </p>
      </div>
    </header>
  )
}

export function PuntosTabs({ current, season, league }: { current: 'ranking' | 'premios'; season?: SeasonOption; league: League }) {
  return (
    <nav className="pn-tabs" aria-label="Secciones de puntos">
      <Link href={puntosHref('/panel/puntos', season, league)} aria-current={current === 'ranking' ? 'page' : undefined}>
        Ranking
      </Link>
      <Link href={puntosHref('/panel/puntos/premios', season, league)} aria-current={current === 'premios' ? 'page' : undefined}>
        Premios
      </Link>
    </nav>
  )
}

/** Grupo de links que se comporta como un selector (la opción elegida lleva aria-current). */
export function LinkSwitch({ label, items }: { label: string; items: { key: string; href: string; label: string; current: boolean }[] }) {
  return (
    <nav className="gn-switch" aria-label={label}>
      <span className="gn-switch-label" aria-hidden="true">
        {label}
      </span>
      <span className="gn-seg">
        {items.map((item) => (
          <Link key={item.key} href={item.href} aria-current={item.current ? 'page' : undefined}>
            {item.label}
          </Link>
        ))}
      </span>
    </nav>
  )
}

/** Selectores de temporada (si hay más de una) y de liga para una página de Puntos. */
export function PuntosFilters({
  path,
  seasons,
  season,
  league,
}: {
  path: string
  seasons: SeasonOption[]
  season: SeasonOption
  league: League
}) {
  return (
    <div className="gn-toolbar">
      {seasons.length > 1 && (
        <LinkSwitch
          label="Temporada"
          items={seasons.map((s) => ({ key: s.id, href: puntosHref(path, s, league), label: s.name, current: s.id === season.id }))}
        />
      )}
      <LinkSwitch
        label="Liga"
        items={[
          { key: 'clientes', href: puntosHref(path, season, 'clientes'), label: 'Clientes', current: league === 'clientes' },
          { key: 'rrpp', href: puntosHref(path, season, 'rrpp'), label: 'RRPP', current: league === 'rrpp' },
        ]}
      />
    </div>
  )
}

/** Sin temporadas no hay puntos: se crean desde el selector de temporada de Eventos. */
export function NoSeasons() {
  return (
    <div className="pn-panel">
      <div className="pn-empty">
        <strong>Todavía no hay temporadas.</strong>
        <p>Los puntos se cuentan por temporada: creá la primera desde el selector de temporada en Eventos.</p>
        <Link href="/panel/eventos" className="pn-btn">
          Ir a Eventos
        </Link>
      </div>
    </div>
  )
}
