'use client'

import { useId, useRef, useState } from 'react'
import { RewardForm } from './RewardForm'

/** Botón "Crear premio" y el formulario que despliega. */
export function NewReward({ nextOrder }: { nextOrder: number }) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  return (
    <div className="pn-stack">
      <div>
        <button ref={toggle} type="button" className="pn-btn gn-tap" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          Crear premio
        </button>
      </div>
      <section id={panelId} className="pn-panel gn-new-reward" aria-label="Premio nuevo" hidden={!open}>
        {open && (
          <>
            <h2 className="pn-panel-title">Premio nuevo</h2>
            <RewardForm
              nextOrder={nextOrder}
              onDone={() => {
                setOpen(false)
                toggle.current?.focus()
              }}
            />
          </>
        )}
      </section>
    </div>
  )
}
