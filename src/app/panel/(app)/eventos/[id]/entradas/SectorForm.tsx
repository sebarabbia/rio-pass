'use client'

import { useActionState, useRef, useState } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import { sameSector, SECTOR_DESCRIPTION_MAX, SECTOR_NAME_MAX } from '@/lib/event-defaults'
import { createTicketType, updateTicketType } from './actions'

export type SectorValues = { name: string; description: string; price: string; quantity: string; salesStart: string; salesEnd: string }

type Props = {
  eventId: string
  /** Sin id es el formulario de "Nuevo sector". */
  id?: string
  initial?: SectorValues
  /** Al crear: sectores habituales que esta fecha todavía no tiene. */
  suggestions?: string[]
}

const EMPTY: SectorValues = { name: '', description: '', price: '', quantity: '', salesStart: '', salesEnd: '' }

// Los redirect()/notFound() de Next viajan como errores con este prefijo: hay que dejarlos pasar.
function isNextControlFlow(err: unknown) {
  return typeof err === 'object' && err !== null && 'digest' in err && String(err.digest).startsWith('NEXT_')
}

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
export function SectorForm({ eventId, id, initial = EMPTY, suggestions = [] }: Props) {
  const isNew = !id
  const nameInput = useRef<HTMLInputElement>(null)
  // Lo que dice el campo del nombre, para marcar la sugerencia elegida.
  const [typedName, setTypedName] = useState('')
  const [kept, formAction] = useActionState(async (_prev: SectorValues | null, formData: FormData) => {
    try {
      const result = await (isNew ? createTicketType(formData) : updateTicketType(formData))
      if (result?.error) {
        toast(result.error, 'error')
        return valuesOf(formData)
      }
      toast(isNew ? 'Sector creado' : 'Cambios guardados')
      setTypedName('')
      return null
    } catch (err) {
      if (isNextControlFlow(err)) throw err
      toast('No se pudo guardar. Probá de nuevo.', 'error')
      return valuesOf(formData)
    }
  }, null)

  const values = kept ?? initial
  const key = id ?? 'nuevo'
  const hint = `${key}-hint`
  const descriptionHint = `${key}-desc-hint`

  // Tocar la elegida la destilda.
  function pick(name: string) {
    const next = sameSector(typedName.trim(), name) ? '' : name
    if (nameInput.current) nameInput.current.value = next
    setTypedName(next)
  }

  return (
    <form action={formAction} className="pn-form fe-sector-form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      {id && <input type="hidden" name="id" value={id} />}
      {suggestions.length > 0 && (
        <div className="fe-suggest" role="group" aria-labelledby={`${key}-suggest`}>
          <p id={`${key}-suggest`} className="pn-label">
            Elegí uno de los habituales o escribí otro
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
          />
        </label>
        <label className="pn-field">
          <span>Precio</span>
          <input name="price" inputMode="decimal" defaultValue={values.price} placeholder="Gratis" autoComplete="off" aria-describedby={hint} />
        </label>
        <label className="pn-field">
          <span>Cupo online</span>
          <input name="quantity" type="number" inputMode="numeric" min={0} max={100000} defaultValue={values.quantity} placeholder="Sin tope" aria-describedby={hint} />
        </label>
      </div>
      <div className="pn-field">
        <label htmlFor={`${key}-desc`} className="pn-label">
          Descripción <span className="pn-ev-opt">(opcional)</span>
        </label>
        <textarea
          id={`${key}-desc`}
          name="description"
          className="fe-sector-desc"
          rows={2}
          maxLength={SECTOR_DESCRIPTION_MAX}
          defaultValue={values.description}
          placeholder="Ej.: Ingreso hasta las 2 h. Incluye una consumición."
          aria-describedby={descriptionHint}
        />
        <p id={descriptionHint} className="pn-hint">
          Se ve en la web, debajo del nombre. Hasta {SECTOR_DESCRIPTION_MAX} caracteres.
        </p>
      </div>
      <div className="pn-form-row">
        <label className="pn-field">
          <span>Empieza la venta</span>
          <input name="salesStart" type="datetime-local" defaultValue={values.salesStart} aria-describedby={hint} />
        </label>
        <label className="pn-field">
          <span>Termina la venta</span>
          <input name="salesEnd" type="datetime-local" defaultValue={values.salesEnd} aria-describedby={hint} />
        </label>
      </div>
      <div className="fe-form-foot">
        <p id={hint} className="pn-hint">
          Precio en pesos (5000 o 5.000); vacío es gratis y no se vende por la web. Cupo vacío, sin tope. Sin fechas, se
          vende desde ya hasta 4 h después de que empieza la fecha.
        </p>
        <SubmitButton className={isNew ? 'pn-btn' : 'pn-btn is-secondary'} pendingText={isNew ? 'Creando…' : 'Guardando…'}>
          {isNew ? 'Crear sector' : 'Guardar cambios'}
        </SubmitButton>
      </div>
    </form>
  )
}
