import Link from 'next/link'

// Piezas comunes de Puntos: encabezado con sus pestañas y el selector de temporada (?temporada=).

const TABS = [
  { key: 'ranking', href: '/panel/puntos', label: 'Ranking' },
  { key: 'premios', href: '/panel/puntos/premios', label: 'Premios' },
  { key: 'canjes', href: '/panel/puntos/canjes', label: 'Canjes' },
  { key: 'reglas', href: '/panel/puntos/reglas', label: 'Reglas' },
] as const

export type PuntosTab = (typeof TABS)[number]['key']
export type SeasonOption = { id: string; name: string; is_current: boolean }

/** La temporada pedida por URL; si no, la actual; si no, la más nueva. */
export function pickSeason(seasons: SeasonOption[] | null, wanted: unknown) {
  return seasons?.find((s) => s.id === wanted) ?? seasons?.find((s) => s.is_current) ?? seasons?.[0]
}

/** "2027" -> "Temporada 2027"; un nombre con texto ("Verano 2027") queda igual. */
export function seasonLabel(name: string) {
  return /^\d{4}$/.test(name.trim()) ? `Temporada ${name.trim()}` : name
}

/** Link dentro de Puntos que conserva la temporada (si no es la actual). */
export function seasonHref(path: string, season: SeasonOption | undefined) {
  return season && !season.is_current ? `${path}?temporada=${season.id}` : path
}

/** Título de la sección, una línea si hace falta y las pestañas. */
export function PuntosHeader({ current, children }: { current: PuntosTab; children?: React.ReactNode }) {
  return (
    <>
      <header className="pn-head">
        <div className="pn-stack gn-head-text">
          <h1 className="pn-title">Puntos</h1>
          {children && <p className="pn-sub">{children}</p>}
        </div>
      </header>
      <nav className="pn-tabs" aria-label="Secciones de puntos">
        {TABS.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={current === tab.key ? 'page' : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>
    </>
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

/** Selector de temporada; con una sola no hace falta y no se muestra. */
export function SeasonSwitch({ path, seasons, season }: { path: string; seasons: SeasonOption[]; season: SeasonOption }) {
  if (seasons.length < 2) return null
  return (
    <LinkSwitch
      label="Temporada"
      items={seasons.map((s) => ({ key: s.id, href: seasonHref(path, s), label: s.name, current: s.id === season.id }))}
    />
  )
}

/** Sin temporadas no hay puntos: se crean desde el selector de temporada de Eventos. */
export function NoSeasons() {
  return (
    <div className="pn-panel">
      <div className="pn-empty">
        <strong>Todavía no hay temporadas.</strong>
        <p>Creá la primera desde el selector de temporada, en Eventos.</p>
        <Link href="/panel/eventos" className="pn-btn gn-tap">
          Ir a Eventos
        </Link>
      </div>
    </div>
  )
}
