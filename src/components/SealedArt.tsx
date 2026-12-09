/** Candado de las fechas secretas. */
export function LockIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 60" aria-hidden="true">
      <path d="M12 26V17a12 12 0 0 1 24 0v9" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <rect x="4.6" y="26.6" width="38.8" height="30.8" rx="3" fill="none" stroke="currentColor" strokeWidth="3.2" />
      <circle cx="24" cy="39.5" r="4.2" fill="currentColor" />
      <rect x="22.4" y="41" width="3.2" height="8.6" rx="1.6" fill="currentColor" />
    </svg>
  )
}

/**
 * Lo que va en lugar del flyer mientras una fecha es secreta: afiche "sellado"
 * con un candado. `compact` es para las miniaturas (sin texto).
 */
export function SealedArt({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`sealed${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <LockIcon className="sealed-lock" />
      {!compact && <span className="sealed-label">Se revela pronto</span>}
    </span>
  )
}
