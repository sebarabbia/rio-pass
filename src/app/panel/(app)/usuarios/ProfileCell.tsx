'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { toast } from '@/components/Toast'
import type { AppRole } from '@/lib/auth'
import { setProfile } from './actions'
import { SaveProfile } from './SaveProfile'

const FAILED = 'No se pudo cambiar el perfil. Probá de nuevo.'

type Props = {
  userId: string
  name: string
  profile: AppRole
  /** Perfiles para elegir, con su nombre y el color de su etiqueta. */
  options: { value: AppRole; label: string; chip: string }[]
}

/** Perfil de una persona en la lista. «Cambiar» lo edita ahí mismo; al guardar vuelve a verse como las demás filas. */
export function ProfileCell({ userId, name, profile, options }: Props) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(profile)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const select = useRef<HTMLSelectElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const errorId = useId()

  // El foco sigue a lo que se tocó: al abrir va al selector y al cerrar vuelve a «Cambiar».
  useEffect(() => {
    if (open) select.current?.focus()
    else if (wasOpen.current) change.current?.focus()
    wasOpen.current = open
  }, [open])

  function edit() {
    setChoice(profile)
    setError(null)
    setOpen(true)
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    if (choice === profile) return setOpen(false)
    setError(null)
    const data = new FormData()
    data.set('userId', userId)
    data.set('profile', choice)
    start(async () => {
      const result = await setProfile(data).catch(() => ({ error: FAILED }))
      // En la misma transición que los datos nuevos: la fila se cierra ya con el perfil cambiado.
      start(() => {
        if (result.error) return setError(result.error)
        setOpen(false)
        toast(`Perfil de ${name} guardado`)
      })
    })
  }

  if (!open) {
    const current = options.find((o) => o.value === profile)
    return (
      <div className="gn-profile">
        <span className={`pn-chip ${current?.chip ?? ''}`}>{current?.label ?? profile}</span>
        <button ref={change} type="button" className="gn-change" onClick={edit}>
          Cambiar<span className="gn-sr"> el perfil de {name}</span>
        </button>
      </div>
    )
  }

  return (
    <form className="gn-profile-form" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && !pending && setOpen(false)}>
      <select
        ref={select}
        value={choice}
        onChange={(e) => setChoice(e.target.value as AppRole)}
        aria-label={`Perfil de ${name}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <SaveProfile name={name} ask={choice === 'organizador' && choice !== profile} pending={pending} />
      <button type="button" className="pn-btn is-ghost is-sm" disabled={pending} onClick={() => setOpen(false)}>
        Cancelar
      </button>
      {error && (
        <p id={errorId} className="pn-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
