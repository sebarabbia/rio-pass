'use client'

import { useRef, useState } from 'react'
import { chars, cleanSectorName, DEFAULT_SECTORS, MAX_SECTORS, sameSector, SECTOR_NAME_MAX } from '@/lib/event-defaults'

type Option = { name: string; added: boolean }
type Message = { text: string; isError: boolean }

/**
 * Sectores de una fecha nueva: se tildan los que van y se agregan otros a mano. Cada uno
 * viaja como un campo "sector" del formulario.
 */
export function SectorPicker({ suggestions }: { suggestions: string[] }) {
  const [options, setOptions] = useState<Option[]>(() => suggestions.map((name) => ({ name, added: false })))
  const [selected, setSelected] = useState<string[]>(() => suggestions.filter((name) => DEFAULT_SECTORS.includes(name)))
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState<Message | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const full = selected.length >= MAX_SECTORS

  function toggle(name: string, on: boolean) {
    setMessage(null)
    setSelected((prev) => (on ? [...prev, name] : prev.filter((n) => n !== name)))
  }

  function add() {
    input.current?.focus()
    const name = cleanSectorName(draft)
    if (chars(name) < 2) return setMessage({ text: 'Escribí el nombre del sector.', isError: true })
    // Si ya está en la lista se tilda ese, no se repite.
    const known = options.find((o) => sameSector(o.name, name))?.name
    if (known && selected.includes(known)) {
      setDraft('')
      return setMessage({ text: `«${known}» ya está elegido.`, isError: false })
    }
    if (full) return setMessage({ text: `Son hasta ${MAX_SECTORS} sectores: destildá alguno para agregar otro.`, isError: true })
    if (!known) setOptions((prev) => [...prev, { name, added: true }])
    setSelected((prev) => [...prev, known ?? name])
    setDraft('')
    setMessage({ text: `«${known ?? name}» agregado.`, isError: false })
  }

  function remove(name: string) {
    setOptions((prev) => prev.filter((o) => o.name !== name))
    setSelected((prev) => prev.filter((n) => n !== name))
    setMessage({ text: `«${name}» quitado.`, isError: false })
    input.current?.focus() // el botón que tenía el foco ya no está
  }

  return (
    <fieldset className="pn-sectors" aria-describedby="sectors-help">
      <legend className="pn-label">Sectores</legend>
      <ul className="pn-sector-list">
        {options.map(({ name, added }) => {
          const checked = selected.includes(name)
          return (
            <li key={name} className={`pn-sector${checked ? ' is-on' : ''}`}>
              <label>
                <input
                  type="checkbox"
                  name="sector"
                  value={name}
                  checked={checked}
                  disabled={!checked && full}
                  onChange={(e) => toggle(name, e.target.checked)}
                />
                <span>{name}</span>
              </label>
              {added && (
                <button type="button" onClick={() => remove(name)} aria-label={`Quitar ${name}`} title="Quitar">
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
                    <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </li>
          )
        })}
      </ul>

      <div className="pn-field">
        <label htmlFor="sector-otro" className="pn-label">
          Agregar otro
        </label>
        <div className="pn-sector-add">
          {/* También se llama "sector": si quedó escrito sin tocar Agregar, se guarda igual. */}
          <input
            ref={input}
            id="sector-otro"
            name="sector"
            value={draft}
            maxLength={SECTOR_NAME_MAX}
            autoComplete="off"
            placeholder="Ej.: Terraza"
            onChange={(e) => {
              setDraft(e.target.value)
              setMessage(null)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault() // agrega el sector en vez de enviar el formulario
              add()
            }}
          />
          <button type="button" className="pn-btn is-secondary" onClick={add}>
            Agregar
          </button>
        </div>
        <p className={message?.isError ? 'pn-error' : 'pn-hint'} role="status">
          {message?.text}
        </p>
      </div>

      <p id="sectors-help" className="pn-hint">
        Se ven en la web y se eligen al generar cada QR. Precios, cupos y descripción se cargan después, en Entradas.
      </p>
    </fieldset>
  )
}
