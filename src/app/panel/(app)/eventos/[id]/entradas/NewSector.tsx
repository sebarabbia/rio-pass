'use client'

import { useId, useRef, useState } from 'react'
import { SectorForm } from './SectorForm'

/** Título de la pantalla con el botón que abre el formulario de un sector nuevo. */
export function NewSector({ eventId, suggestions, startOpen }: { eventId: string; suggestions: string[]; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const toggle = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  return (
    <>
      <div className="fe-section-head">
        <h2 id="h-sectores" className="fe-section-title">Sectores</h2>
        <button ref={toggle} type="button" className="pn-btn is-secondary" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          Nuevo sector
        </button>
      </div>
      <section id={panelId} className="pn-panel fe-new-sector" aria-label="Nuevo sector" hidden={!open}>
        {open && (
          <SectorForm
            eventId={eventId}
            suggestions={suggestions}
            onCreated={() => {
              setOpen(false)
              toggle.current?.focus()
            }}
          />
        )}
      </section>
    </>
  )
}
