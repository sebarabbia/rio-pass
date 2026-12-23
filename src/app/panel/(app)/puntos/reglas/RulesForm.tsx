'use client'

import { useActionState, useEffect, useRef } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { toast } from '@/components/Toast'
import type { PointsRules } from '@/lib/rewards-shared'
import { saveRules, type SaveRulesState } from './actions'
import { RULE_GROUPS, ruleMax } from './rules'

export function RulesForm({ rules }: { rules: PointsRules }) {
  const form = useRef<HTMLFormElement>(null)
  const [state, formAction] = useActionState<SaveRulesState, FormData>(async (prev, formData) => {
    const next = await saveRules(prev, formData)
    if (next.message) toast(next.message)
    return next
  }, {})

  // Con un error, el foco va a la regla que hay que corregir.
  useEffect(() => {
    const input = state.field ? form.current?.elements.namedItem(state.field) : null
    if (input instanceof HTMLElement) input.focus()
  }, [state])

  return (
    <form ref={form} action={formAction} className="pn-form gn-narrow" noValidate>
      {RULE_GROUPS.map((group) => (
        <section key={group.id} className="pn-panel" aria-labelledby={`h-${group.id}`}>
          <h2 id={`h-${group.id}`} className="pn-panel-title">
            {group.title}
          </h2>
          <div className="gn-rules">
            {group.fields.map(({ key, label, hint }) => {
              const invalid = state.field === key
              return (
                <div key={key} className="gn-rule">
                  <label htmlFor={`rule-${key}`} className="gn-rule-label">
                    {label}
                  </label>
                  <input
                    id={`rule-${key}`}
                    name={key}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={ruleMax(key)}
                    step={1}
                    // Al terminar, React vuelve el formulario a estos valores: lo último que se mandó.
                    defaultValue={state.values?.[key] ?? rules[key]}
                    aria-describedby={[hint && `rule-${key}-hint`, invalid && 'rules-error'].filter(Boolean).join(' ') || undefined}
                    aria-invalid={invalid || undefined}
                    required
                  />
                  {hint && (
                    <p id={`rule-${key}-hint`} className="pn-hint">
                      {hint}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}

      {state.error && (
        <p id="rules-error" className="pn-error" role="alert">
          {state.error}
        </p>
      )}
      <div>
        <SubmitButton className="pn-btn gn-tap">Guardar reglas</SubmitButton>
      </div>
    </form>
  )
}
