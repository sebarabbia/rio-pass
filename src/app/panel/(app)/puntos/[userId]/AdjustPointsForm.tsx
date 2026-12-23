'use client'

import { useActionState } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import { adjustPoints, type AdjustPointsState } from '../actions'

export function AdjustPointsForm({ userId, seasonId, seasonName }: { userId: string; seasonId: string; seasonName: string }) {
  const [state, formAction] = useActionState<AdjustPointsState, FormData>(async (prev, formData) => {
    const next = await adjustPoints(prev, formData)
    if (next.message) toast(next.message)
    return next
  }, {})
  // Si hubo un error, el formulario vuelve con lo que se había escrito.
  const values = state.error ? state.values : undefined

  return (
    <section className="pn-panel" aria-labelledby="h-adjust">
      <div className="pn-panel-head">
        <h2 id="h-adjust" className="pn-panel-title">
          Sumar o restar puntos
        </h2>
        <p className="pn-panel-note">{seasonName}</p>
      </div>
      <form action={formAction} className="pn-form" noValidate>
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="seasonId" value={seasonId} />
        <div className="pn-form-row">
          <label className="pn-field">
            <span>Puntos</span>
            <input
              name="points"
              type="number"
              inputMode="numeric"
              step={1}
              min={-10000}
              max={10000}
              placeholder="20 o -10"
              defaultValue={values?.points ?? ''}
              required
            />
          </label>
          <label className="pn-field">
            <span>Motivo</span>
            {/* Un select no toma un defaultValue nuevo: la key lo vuelve a crear con el motivo que se había elegido. */}
            <select key={values?.reason} name="reason" defaultValue={values?.reason ?? 'premio'}>
              <option value="premio">Bonus (suma puntos)</option>
              <option value="ajuste">Ajuste (corrección)</option>
            </select>
          </label>
        </div>
        <div className="pn-field">
          <label className="pn-label" htmlFor="adj-note">
            Nota
          </label>
          <input
            id="adj-note"
            name="note"
            maxLength={200}
            placeholder="Ej.: cumpleaños, sorteo de Instagram, ingreso no registrado"
            defaultValue={values?.note ?? ''}
            aria-describedby="adj-note-hint"
          />
          <p id="adj-note-hint" className="pn-hint">
            Obligatoria en los ajustes. La persona la ve en su cuenta.
          </p>
        </div>
        <p className="pn-hint">No se puede borrar: para corregirlo, cargá otro al revés.</p>
        {state.error && (
          <p className="pn-error" role="alert">
            {state.error}
          </p>
        )}
        <div>
          <SubmitButton className="pn-btn gn-tap" pendingText="Cargando…">
            Cargar movimiento
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}
