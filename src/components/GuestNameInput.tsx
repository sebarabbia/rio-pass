'use client'

import { useId, useEffect, useMemo, useRef, useState } from 'react'

export type GuestSuggestion = { id: string; name: string; email: string; phone: string | null; rrpp?: boolean }

/** "Tomás Giménez" -> "tomas gimenez": se busca sin importar tildes ni mayúsculas. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const words = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Cada palabra escrita es el comienzo de alguna del nombre, en cualquier orden. Sin escribir nada, van todos. */
const matches = (name: string[], typed: string[]) => typed.every((t) => name.some((n) => n.startsWith(t)))

type Props = {
  people: GuestSuggestion[]
  search?: (text: string) => Promise<GuestSuggestion[]>
  id: string
  className?: string
  maxLength?: number
  defaultValue?: string
}

/**
 * «Nombre del invitado» que además es un desplegable de los usuarios, con los RRPP primero y marcados: se abre al tocar el
 * campo vacío o la flechita, y escribir filtra. Al elegir a alguien completa también el email y el
 * celular del mismo formulario. Escribir cualquier otro nombre anda como siempre.
 */
export function GuestNameInput({ people, search, id, className, maxLength, defaultValue }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [extra, setExtra] = useState<GuestSuggestion[]>([])
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const picked = useRef<GuestSuggestion | null>(null)
  const touch = useRef(false)
  const listId = useId()

  // Los de la página y los que trajo la búsqueda, sin repetir.
  const index = useMemo(() => {
    const known = new Set(people.map((p) => p.id))
    return [...people, ...extra.filter((p) => !known.has(p.id))].map((person) => ({ person, words: [...words(person.name), plain(person.email)] }))
  }, [people, extra])
  const typed = words(query)

  // Mientras se escribe, busca entre todos: en la página vienen los primeros nada más.
  useEffect(() => {
    if (!search || !open || query.trim().length < 2) return
    let alive = true
    const timer = setTimeout(() => {
      search(query).then(
        (people) => alive && setExtra(people),
        () => {}, // sin señal quedan los que ya estaban
      )
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [open, query, search])

  const found = open ? index.filter((p) => matches(p.words, typed)) : []
  const shown = found.length > 0
  const optionId = (i: number) => `${listId}-${i}`

  function field(name: string) {
    const el = input.current?.form?.elements.namedItem(name)
    return el instanceof HTMLInputElement ? el : null
  }

  /** Abre la lista filtrada por `text` (vacío: todos). */
  function show(text: string) {
    setQuery(text)
    setOpen(true)
    setActive(-1)
  }

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function pick(person: GuestSuggestion) {
    // Se pisan los dos: si quedara el celular de otra persona, el QR se mandaría a quien no es.
    if (input.current) input.current.value = person.name
    const email = field('email')
    const phone = field('phone')
    if (email) email.value = person.email
    if (phone) phone.value = person.phone ?? ''
    picked.current = person
    close()
    // Con el dedo, se baja el teclado para ver lo que se completó.
    if (touch.current) input.current?.blur()
  }

  function onChange(value: string) {
    show(value)
    // Se eligió a alguien y ahora se escribe otro nombre: sus datos no pueden quedar para otra persona.
    const last = picked.current
    const typed = words(value)
    if (!last || (typed.length > 0 && matches(words(last.name), typed))) return
    picked.current = null
    const email = field('email')
    const phone = field('phone')
    if (email?.value === last.email) email.value = ''
    if (phone && phone.value === (last.phone ?? '')) phone.value = ''
  }

  function move(to: number) {
    setActive(to)
    list.current?.children[to]?.scrollIntoView({ block: 'nearest' })
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) return show(e.currentTarget.value)
      const step = e.key === 'ArrowDown' ? 1 : -1
      move(active < 0 && step < 0 ? found.length - 1 : (active + step + found.length) % found.length)
    } else if (e.key === 'Enter' && shown && active >= 0) {
      e.preventDefault()
      touch.current = false
      pick(found[active].person)
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault()
      close()
    }
  }

  return (
    <div className="guest-combo">
      <input
        ref={input}
        id={id}
        name="name"
        className={className}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        maxLength={maxLength}
        defaultValue={defaultValue}
        required
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onClick={(e) => !shown && !e.currentTarget.value.trim() && show('')}
        onBlur={close}
      />
      {/* Para el dedo y el mouse; con el teclado se abre con la flecha abajo. */}
      <button
        type="button"
        className="guest-combo-open"
        tabIndex={-1}
        aria-label="Ver los usuarios"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          input.current?.focus()
          if (shown) close()
          else show('')
        }}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {/* mousedown no le saca el foco al campo: si no, la lista se cierra antes del clic. */}
      <ul ref={list} id={listId} role="listbox" aria-label="Usuarios" hidden={!shown} onMouseDown={(e) => e.preventDefault()}>
        {found.map(({ person }, i) => (
          <li
            key={person.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            onPointerDown={(e) => (touch.current = e.pointerType === 'touch')}
            onClick={() => pick(person)}
          >
            <span>
              {person.name}
              {person.rrpp && <span className="pn-chip is-dark">RRPP</span>}
            </span>
            <span>{person.email}</span>
          </li>
        ))}
      </ul>
      <span className="guest-combo-count" role="status">
        {shown ? `${found.length} ${found.length === 1 ? 'persona' : 'personas'}` : ''}
      </span>
    </div>
  )
}
