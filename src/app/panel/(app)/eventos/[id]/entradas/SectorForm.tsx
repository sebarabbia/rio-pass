'use client'

import { useActionState } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import { createTicketType, updateTicketType } from './actions'

export type SectorValues = { name: string; price: string; quantity: string; salesStart: string; salesEnd: string }

type Props = {
  eventId: string
  /** Sin id es el formulario de "Nuevo sector". */
  id?: string
  initial?: SectorValues
}

const EMPTY: SectorValues = { name: '', price: '', quantity: '', salesStart: '', salesEnd: '' }

// Los redirect()/notFound() de Next viajan como errores con este prefijo: hay que dejarlos pasar.
function isNextControlFlow(err: unknown) {
  return typeof err === 'object' && err !== null && 'digest' in err && String(err.digest).startsWith('NEXT_')
}

function valuesOf(formData: FormData): SectorValues {
  const get = (key: string) => String(formData.get(key) ?? '')
  return { name: get('name'), price: get('price'), quantity: get('quantity'), salesStart: get('salesStart'), salesEnd: get('salesEnd') }
}

/**
 * Datos de un sector (eTicket). Si la acción devuelve un error, el formulario
 * conserva lo que se escribió; si sale bien, avisa y vuelve a lo guardado.
 */
export function SectorForm({ eventId, id, initial = EMPTY }: Props) {
  const isNew = !id
  const [kept, formAction] = useActionState(async (_prev: SectorValues | null, formData: FormData) => {
    try {
      const result = await (isNew ? createTicketType(formData) : updateTicketType(formData))
      if (result?.error) {
        toast(result.error, 'error')
        return valuesOf(formData)
      }
      toast(isNew ? 'Sector creado' : 'Cambios guardados')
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

  return (
    <form action={formAction} className="pn-form fe-sector-form" noValidate>
      <input type="hidden" name="eventId" value={eventId} />
      {id && <input type="hidden" name="id" value={id} />}
      <div className="pn-form-row">
        <label className="pn-field">
          <span>Nombre</span>
          <input name="name" defaultValue={values.name} maxLength={60} required autoComplete="off" placeholder={isNew ? 'Ej.: Preventa o Mesa VIP' : undefined} />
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
