'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { toast } from '@/components/Toast'
import { createSeason } from './season-actions'

export type SeasonOption = { id: string; name: string; starts_on: string; ends_on: string; is_current: boolean }

type Props = {
  seasons: SeasonOption[]
  /** Id de la temporada que se está viendo, o 'sin' (fechas sin temporada). */
  selected: string
  /** Ofrecer "Sin temporada" (hay fechas sin temporada asignada). */
  showNone: boolean
}

// Las fechas de la temporada son días (sin hora): se muestran tal cual.
const dateFormat = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const formatDate = (iso: string) => dateFormat.format(new Date(`${iso}T00:00:00Z`)).replace(/\./g, '')

// Los redirect() de Next viajan como errores con este prefijo: hay que dejarlos pasar.
function isNextControlFlow(err: unknown) {
  return typeof err === 'object' && err !== null && 'digest' in err && String(err.digest).startsWith('NEXT_')
}

/** Selector de temporada de la lista de eventos: cambiar de temporada o crear una nueva. */
export function SeasonPicker({ seasons, selected, showNone }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  // Si el botón quedó cerca del borde izquierdo (encabezado en dos renglones), el menú se abre hacia la derecha.
  const [alignStart, setAlignStart] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const wasCreating = useRef(false)
  const id = useId()
  const popId = `${id}-temporadas`

  const season = seasons.find((s) => s.id === selected)

  function close(returnFocus: boolean) {
    setOpen(false)
    if (returnFocus) toggle.current?.focus()
  }

  // Al abrir: foco en la temporada elegida. Escape o un clic afuera lo cierran.
  useEffect(() => {
    if (!open) return
    const links = list.current?.querySelectorAll<HTMLAnchorElement>('a')
    const target = list.current?.querySelector<HTMLAnchorElement>('a[aria-current]') ?? links?.[0] ?? newButton.current
    target?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
      toggle.current?.focus()
    }
    function onPointerDown(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  // El formulario de temporada nueva: foco en el nombre al abrirlo y de vuelta al botón al cancelarlo.
  useEffect(() => {
    if (creating) nameInput.current?.focus()
    else if (wasCreating.current && open) newButton.current?.focus()
    wasCreating.current = creating
  }, [creating, open])

  // Con onSubmit (y no action=) para que el formulario no se vacíe si hay un error.
  function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    setError(null)
    startTransition(async () => {
      try {
        const result = await createSeason(formData)
        if (!result.id) return setError(result.error ?? 'No se pudo crear la temporada. Probá de nuevo.')
        toast(`Temporada «${result.name}» creada`)
        if (result.warning) toast(result.warning, 'error')
        setCreating(false)
        close(true)
        router.push(`/panel/eventos?temporada=${result.id}`)
      } catch (err) {
        if (isNextControlFlow(err)) throw err
        setError('No se pudo crear la temporada. Probá de nuevo.')
      }
    })
  }

  return (
    <div
      ref={root}
      className="pn-season"
      onBlur={(e) => {
        // Si el foco sale del selector (con Tab), se cierra.
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false)
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="pn-season-toggle"
        aria-expanded={open}
        aria-controls={popId}
        onClick={(e) => {
          if (!open) setAlignStart(e.currentTarget.getBoundingClientRect().right < 360)
          setOpen(!open)
        }}
      >
        {season ? (
          <>
            <span className="pn-season-toggle-label">Temporada</span>
            <span className="pn-season-toggle-name">{season.name}</span>
          </>
        ) : (
          <span className="pn-season-toggle-name">Sin temporada</span>
        )}
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="pn-season-chevron">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="pn-season-scrim" hidden={!open} onClick={() => close(true)} aria-hidden="true" />

      <div id={popId} className={`pn-season-pop${alignStart ? ' is-start' : ''}`} hidden={!open} role="group" aria-labelledby={`${id}-titulo`}>
        <p id={`${id}-titulo`} className="pn-season-pop-title">Temporadas</p>
        {seasons.length === 0 && !showNone ? (
          <p className="pn-hint">Todavía no hay temporadas. Creá la primera.</p>
        ) : (
          <ul ref={list} className="pn-season-list">
            {seasons.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/panel/eventos?temporada=${s.id}`}
                  aria-current={s.id === selected ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <span className="pn-season-item">
                    <span className="pn-season-item-name">{s.name}</span>
                    {s.is_current && <span className="pn-chip is-ok">Actual</span>}
                  </span>
                  <span className="pn-season-item-dates">
                    {formatDate(s.starts_on)} al {formatDate(s.ends_on)}
                  </span>
                </Link>
              </li>
            ))}
            {showNone && (
              <li>
                <Link href="/panel/eventos?temporada=sin" aria-current={selected === 'sin' ? 'page' : undefined} onClick={() => setOpen(false)}>
                  <span className="pn-season-item-name">Sin temporada</span>
                  <span className="pn-season-item-dates">Fechas que no están en ninguna</span>
                </Link>
              </li>
            )}
          </ul>
        )}

        <div className="pn-season-new">
          {creating ? (
            <form onSubmit={onCreate} className="pn-form pn-season-form" noValidate>
              <p className="pn-panel-title">Nueva temporada</p>
              <div className="pn-field">
                <label htmlFor={`${id}-nombre`} className="pn-label">Nombre</label>
                <input ref={nameInput} id={`${id}-nombre`} name="name" placeholder="2028" maxLength={60} autoComplete="off" required />
              </div>
              <div className="pn-season-dates">
                <div className="pn-field">
                  <label htmlFor={`${id}-desde`} className="pn-label">Empieza</label>
                  <input id={`${id}-desde`} name="startsOn" type="date" required />
                </div>
                <div className="pn-field">
                  <label htmlFor={`${id}-hasta`} className="pn-label">Termina</label>
                  <input id={`${id}-hasta`} name="endsOn" type="date" required />
                </div>
              </div>
              <label className="pn-check">
                <input type="checkbox" name="current" defaultChecked aria-describedby={`${id}-actual`} />
                <span>Marcar como actual</span>
              </label>
              <p id={`${id}-actual`} className="pn-hint">
                La actual es la que muestra el ranking de la web y la que se elige al crear una fecha.
              </p>
              {error && (
                <p className="pn-error" role="alert">
                  {error}
                </p>
              )}
              <div className="pn-actions">
                <button type="submit" className="pn-btn is-sm" disabled={pending} aria-busy={pending}>
                  {pending ? 'Creando…' : 'Crear temporada'}
                </button>
                <button
                  type="button"
                  className="pn-btn is-ghost is-sm"
                  onClick={() => {
                    setError(null)
                    setCreating(false)
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <button ref={newButton} type="button" className="pn-btn is-secondary is-sm is-block" onClick={() => setCreating(true)}>
              Nueva temporada
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
