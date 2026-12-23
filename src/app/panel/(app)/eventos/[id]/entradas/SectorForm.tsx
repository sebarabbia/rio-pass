'use client'

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import { sameSector, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { isNextControlFlow } from '../../../../_components/next-flow'
import { createTicketType, updateTicketType } from './actions'

export type SectorValues = { name: string; description: string; price: string; quantity: string; salesStart: string; salesEnd: string }

type Props = {
  eventId: string
  /** Sin id es el formulario de "Nuevo sector". */
  id?: string
  initial?: SectorValues
  /** Al crear: sectores habituales que esta fecha todavía no tiene. */
  suggestions?: string[]
  /** Al crear: se llama cuando el sector ya quedó guardado. */
  onCreated?: () => void
}

type FormState = { kept: SectorValues; error: string; field?: string } | null

const EMPTY: SectorValues = { name: '', description: '', price: '', quantity: '', salesStart: '', salesEnd: '' }

function valuesOf(formData: FormData): SectorValues {
  const get = (key: string) => String(formData.get(key) ?? '')
  return {
    name: get('name'),
    description: get('description'),
    price: get('price'),
    quantity: get('quantity'),
    salesStart: get('salesStart'),
    salesEnd: get('salesEnd'),
  }
}

/**
 * Datos de un sector (eTicket). Si la acción devuelve un error, el formulario
 * conserva lo que se escribió; si sale bien, avisa y vuelve a lo guardado.
 */
export function SectorForm({ eventId, id, initial = EMPTY, suggestions = [], onCreated }: Props) {
  const isNew = !id
  const form = useRef<HTMLFormElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  // Lo que dice el campo del nombre, para marcar la sugerencia elegida.
  const [typedName, setTypedName] = useState('')
  const [state, formAction] = useActionState<FormState, FormData>(async (_prev, formData) => {
    try {
      const result = await (isNew ? createTicketType(formData) : updateTicketType(formData))
      if (result?.error) return { kept: valuesOf(formData), error: result.error, field: result.field }
      toast(isNew ? 'Sector creado' : 'Cambios guardados')
      setTypedName('')
      onCreated?.()
      return null
    } catch (err) {
      if (isNextControlFlow(err)) throw err
      return { kept: valuesOf(formData), error: 'No se pudo guardar. Revisá tu conexión y probá de nuevo.' }
    }
  }, null)

  const values = state?.kept ?? initial
  const key = id ?? 'nuevo'
  const errorId = `${key}-error`
  /** Marca el campo que hay que corregir y lo une a su error. */
  const check = (field: string) => (state?.field === field ? { 'aria-invalid': true, 'aria-describedby': errorId } : undefined)

  // Con un error, el foco va al campo que hay que corregir.
  useEffect(() => {
    const input = state?.field ? form.current?.elements.namedItem(state.field) : null
    if (input instanceof HTMLElement) input.focus()
  }, [state])

  // Un número o una fecha a medio escribir viaja vacío: sin esto, el cupo quedaría "sin tope".
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const broken = Array.from(e.currentTarget.elements).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.badInput)
    if (!broken) return
    e.preventDefault()
    broken.focus()
    toast('Ese campo quedó a medio completar.', 'error')
  }

  // Tocar la elegida la destilda.
  function pick(name: string) {
    const next = sameSector(typedName.trim(), name) ? '' : name
    if (nameInput.current) nameInput.current.value = next
    setTypedName(next)
  }

  return (
    <form ref={form} action={formAction} onSubmit={onSubmit} className="pn-form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      {id && <input type="hidden" name="id" value={id} />}
      {suggestions.length > 0 && (
        <div className="fe-suggest" role="group" aria-labelledby={`${key}-suggest`}>
          <p id={`${key}-suggest`} className="pn-label">
            Habituales
          </p>
          <div className="fe-suggest-list">
            {suggestions.map((name) => (
              <button key={name} type="button" className="fe-suggest-chip" aria-pressed={sameSector(typedName.trim(), name)} onClick={() => pick(name)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="pn-form-row">
        <label className="pn-field">
          <span>Nombre</span>
          <input
            ref={nameInput}
            name="name"
            defaultValue={values.name}
            maxLength={SECTOR_NAME_MAX}
            required
            autoComplete="off"
            placeholder={isNew ? 'Ej.: Preventa o Mesa VIP' : undefined}
            onChange={(e) => setTypedName(e.target.value)}
            {...check('name')}
          />
        </label>
        <label className="pn-field">
          <span>Precio</span>
          <input name="price" inputMode="decimal" defaultValue={values.price} placeholder="Gratis" autoComplete="off" {...check('price')} />
        </label>
        <label className="pn-field">
          <span>Cupo online</span>
          <input name="quantity" type="number" inputMode="numeric" min={0} max={100000} defaultValue={values.quantity} placeholder="Sin tope" {...check('quantity')} />
        </label>
      </div>
      <div className="pn-field">
        <label htmlFor={`${key}-desc`} className="pn-label">
          Descripción <span className="pn-ev-opt">(opcional, se ve en la web)</span>
        </label>
        <textarea
          id={`${key}-desc`}
          name="description"
          className="fe-sector-desc"
          rows={2}
          maxLength={SECTOR_DESCRIPTION_MAX}
          defaultValue={values.description}
          placeholder="Ej.: Ingreso hasta las 2 h. Incluye una consumición."
          {...check('description')}
        />
      </div>
      <div className="pn-form-row">
        <label className="pn-field">
          <span>
            Empieza la venta <span className="pn-ev-opt">(opcional)</span>
          </span>
          <input name="salesStart" type="datetime-local" defaultValue={values.salesStart} {...check('salesStart')} />
        </label>
        <label className="pn-field">
          <span>
            Termina la venta <span className="pn-ev-opt">(opcional)</span>
          </span>
          <input name="salesEnd" type="datetime-local" defaultValue={values.salesEnd} {...check('salesEnd')} />
        </label>
      </div>
      {state && (
        <p id={errorId} className="pn-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="fe-form-foot">
        <p className="pn-hint">Sin precio no se vende en la web.</p>
        <SubmitButton className={isNew ? 'pn-btn' : 'pn-btn is-secondary'} pendingText={isNew ? 'Creando…' : 'Guardando…'}>
          {isNew ? 'Crear sector' : 'Guardar cambios'}
        </SubmitButton>
      </div>
    </form>
  )
}
