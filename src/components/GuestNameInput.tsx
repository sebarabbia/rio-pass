'use client'

import { useId, useMemo, useRef, useState } from 'react'

export type GuestSuggestion = { id: string; name: string; email: string; phone: string | null }

const MAX = 8

/** "Tomás Giménez" -> "tomas gimenez": se busca sin importar tildes ni mayúsculas. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const words = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Cada palabra escrita es el comienzo de alguna del nombre, en cualquier orden. */
const matches = (name: string[], typed: string[]) => typed.length > 0 && typed.every((t) => name.some((n) => n.startsWith(t)))

type Props = {
  people: GuestSuggestion[]
  id: string
  className?: string
  maxLength?: number
  defaultValue?: string
}

/**
 * «Nombre del invitado» que además sugiere gente conocida (los RRPP): al elegir a alguien completa
 * también el email y el celular del mismo formulario. Escribir cualquier otro nombre anda como siempre.
 */
export function GuestNameInput({ people, id, className, maxLength, defaultValue }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const picked = useRef<GuestSuggestion | null>(null)
  const touch = useRef(false)
  const listId = useId()

  const index = useMemo(() => people.map((person) => ({ person, words: words(person.name) })), [people])
  const typed = words(query)
  const found = open ? index.filter((p) => matches(p.words, typed)).slice(0, MAX) : []
  const shown = found.length > 0
  const optionId = (i: number) => `${listId}-${i}`

  function field(name: string) {
    const el = input.current?.form?.elements.namedItem(name)
    return el instanceof HTMLInputElement ? el : null
  }

  function pick(person: GuestSuggestion) {
    // Se pisan los dos: si quedara el celular de otra persona, el QR se mandaría a quien no es.
    if (input.current) input.current.value = person.name
    const email = field('email')
    const phone = field('phone')
    if (email) email.value = person.email
    if (phone) phone.value = person.phone ?? ''
    picked.current = person
    setOpen(false)
    setActive(-1)
    // Con el dedo, se baja el teclado para ver lo que se completó.
    if (touch.current) input.current?.blur()
  }

  function onChange(value: string) {
    setQuery(value)
    setOpen(true)
    setActive(-1)
    // Se eligió a alguien y ahora se escribe otro nombre: sus datos no pueden quedar para otra persona.
    const last = picked.current
    if (!last || matches(words(last.name), words(value))) return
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
      if (!shown) {
        setQuery(e.currentTarget.value)
        setOpen(true)
        return
      }
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      move(active < 0 && step < 0 ? found.length - 1 : (active + step + found.length) % found.length)
    } else if (e.key === 'Enter' && shown && active >= 0) {
      e.preventDefault()
      touch.current = false
      pick(found[active].person)
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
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
        onBlur={() => setOpen(false)}
      />
      {/* mousedown no le saca el foco al campo: si no, la lista se cierra antes del clic. */}
      <ul ref={list} id={listId} role="listbox" aria-label="RRPP que coinciden" hidden={!shown} onMouseDown={(e) => e.preventDefault()}>
        {found.map(({ person }, i) => (
          <li
            key={person.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            onPointerDown={(e) => (touch.current = e.pointerType === 'touch')}
            onClick={() => pick(person)}
          >
            <span>{person.name}</span>
            <span>{person.email}</span>
          </li>
        ))}
      </ul>
      <span className="guest-combo-count" role="status">
        {shown ? `${found.length} ${found.length === 1 ? 'RRPP coincide' : 'RRPP coinciden'}` : ''}
      </span>
    </div>
  )
}
