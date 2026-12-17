'use client'

import { useActionState, useId } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import { savePrize, type PrizeFormState } from './actions'

type Prize = { id: string; position_from: number; position_to: number; title: string; description: string }

type Props =
  | { prize: Prize; onDone: () => void; seasonId?: never; league?: never; suggestedFrom?: never }
  | { prize?: never; onDone?: never; seasonId: string; league: string; suggestedFrom: number }

/** Alta de un premio (con temporada y liga) o edición de uno (con el premio). */
export function PrizeForm({ prize, onDone, seasonId, league, suggestedFrom }: Props) {
  const uid = useId()
  const [state, formAction] = useActionState<PrizeFormState, FormData>(async (prev, formData) => {
    const next = await savePrize(prev, formData)
    if (next.ok) {
      toast(prize ? 'Premio guardado' : 'Premio agregado')
      onDone?.()
    }
    return next
  }, {})
  // Si hubo un error, el formulario vuelve con lo que se había escrito.
  const values = state.error ? state.values : undefined
  const from = values?.from ?? String(prize?.position_from ?? suggestedFrom ?? '')
  const to = values?.to ?? (prize && prize.position_to !== prize.position_from ? String(prize.position_to) : '')

  return (
    <form action={formAction} className="pn-form" noValidate>
      {prize ? (
        <input type="hidden" name="id" value={prize.id} />
      ) : (
        <>
          <input type="hidden" name="seasonId" value={seasonId} />
          <input type="hidden" name="league" value={league} />
        </>
      )}
      <div className="pn-form-row gn-prize-range">
        <label className="pn-field">
          <span>Desde el puesto</span>
          <input name="from" type="number" inputMode="numeric" min={1} max={1000} step={1} defaultValue={from} required />
        </label>
        <div className="pn-field">
          <label className="pn-label" htmlFor={`${uid}-to`}>
            Hasta el puesto
          </label>
          <input
            id={`${uid}-to`}
            name="to"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            step={1}
            defaultValue={to}
            aria-describedby={`${uid}-to-hint`}
          />
          <p id={`${uid}-to-hint`} className="pn-hint">
            Vacío si es un solo puesto.
          </p>
        </div>
      </div>
      <label className="pn-field">
        <span>Título</span>
        <input name="title" maxLength={80} placeholder="Ej.: Botella de champagne" defaultValue={values?.title ?? prize?.title ?? ''} required />
      </label>
      <div className="pn-field">
        <label className="pn-label" htmlFor={`${uid}-desc`}>
          Descripción
        </label>
        <textarea
          id={`${uid}-desc`}
          name="description"
          maxLength={300}
          rows={3}
          placeholder="Ej.: Para retirar en la barra la última noche de la temporada."
          defaultValue={values?.description ?? prize?.description ?? ''}
          aria-describedby={`${uid}-desc-hint`}
        />
        <p id={`${uid}-desc-hint`} className="pn-hint">
          Opcional, hasta 300 caracteres. Se ve en el ranking de la web.
        </p>
      </div>
      {state.error && (
        <p className="pn-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="pn-actions">
        <SubmitButton className={prize ? 'pn-btn is-sm' : 'pn-btn'} pendingText="Guardando…">
          {prize ? 'Guardar cambios' : 'Agregar premio'}
        </SubmitButton>
        {prize && (
          <button type="button" className="pn-btn is-ghost is-sm" onClick={onDone}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}
