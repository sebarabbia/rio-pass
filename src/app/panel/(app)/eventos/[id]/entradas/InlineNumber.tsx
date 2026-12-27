'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { toast } from '@/components/Toast'
import { isNextControlFlow } from '../../../../_components/next-flow'

type Props = {
  /** Qué se está cambiando, para lectores de pantalla: "Precio de General". */
  label: string
  /** Como se ve cerrado. */
  display: React.ReactNode
  /** Como se escribe en el campo. */
  initial: string
  prefix?: string
  suffix?: string
  placeholder?: string
  className?: string
  /** Lo que se ve al lado mientras se escribe. */
  hint?: (typed: string) => React.ReactNode
  /** Lo que se lee al lado un rato después de guardar. */
  savedText: string
  /** Recibe lo escrito y lo que se veía al tocarlo; `now` es lo que hay si otra persona lo cambió mientras tanto. */
  save: (typed: string, seen: string) => Promise<{ error?: string; now?: string } | void>
  /** Avisa lo que quedó a medio escribir (null: nada). */
  onDraft?: (typed: string | null) => void
}

/** Un número que se cambia ahí mismo: se toca, se escribe y se guarda. */
export function InlineNumber({ label, display, initial, prefix, suffix, placeholder, className = '', hint, savedText, save, onDraft }: Props) {
  const [typed, setTyped] = useState<string | null>(null) // null = cerrado
  const [seen, setSeen] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, startTransition] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const id = useId()
  const open = typed !== null

  // Al abrir, el campo queda listo para escribir encima; al cerrar, el foco vuelve al número.
  useEffect(() => {
    if (open) input.current?.select()
    else if (wasOpen.current) opener.current?.focus()
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 8000)
    return () => clearTimeout(timer)
  }, [saved])

  function close() {
    setTyped(null)
    onDraft?.(null)
    setError(null)
  }

  function submit() {
    if (typed === null || pending) return
    setError(null)
    startTransition(async () => {
      try {
        const result = await save(typed, seen)
        startTransition(() => {
          if (result?.error) {
            setError(result.error)
            if (result.now !== undefined) setSeen(result.now) // ya se le mostró: guardar de nuevo lo confirma
            input.current?.focus()
          } else {
            setSaved(true)
            close()
          }
        })
      } catch (err) {
        if (isNextControlFlow(err)) throw err
        toast('No se pudo guardar. Revisá tu conexión y probá de nuevo.', 'error')
      }
    })
  }

  return (
    <div className={`tt-inline ${className}`}>
      {open ? (
        <form
          className="tt-inline-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !pending) close()
          }}
        >
          <span className="tt-inline-field">
            {prefix && <span aria-hidden="true">{prefix}</span>}
            <input
              ref={input}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                onDraft?.(e.target.value === seen ? null : e.target.value)
              }}
              inputMode="decimal"
              autoComplete="off"
              placeholder={placeholder}
              aria-label={label}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              autoFocus
            />
            {suffix && <span aria-hidden="true">{suffix}</span>}
          </span>
          <button type="submit" className="pn-btn" disabled={pending} aria-busy={pending}>
            {pending ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" className="pn-btn is-ghost" onClick={close} disabled={pending}>
            Cancelar
          </button>
        </form>
      ) : (
        <button
          ref={opener}
          type="button"
          className="tt-inline-open"
          onClick={() => {
            setSaved(false)
            setTyped(initial)
            setSeen(initial)
          }}
        >
          <span className="fe-sr">Cambiar {label.charAt(0).toLowerCase() + label.slice(1)}: </span>
          {display}
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
            <path d="M10.8 2.7 13.3 5.2 5.6 12.9 2.6 13.4 3.1 10.4Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      {hint?.(typed ?? initial)}
      {error && (
        <p id={`${id}-error`} className="pn-error" role="alert">
          {error}
        </p>
      )}
      <p className="tt-saved" role="status">
        {saved && `✓ ${savedText}`}
      </p>
    </div>
  )
}
