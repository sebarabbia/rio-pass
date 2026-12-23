'use client'

import { useId } from 'react'
import { formatShortDay, formatTime } from '@/lib/format'
import type { EntryEvent } from '@/lib/rewards-shared'

/** Una fecha para la entrada libre. `taken`: la persona ya tiene un QR para esa noche. */
export type EntryOption = EntryEvent & { taken: boolean }

/** La única fecha posible viene elegida; con varias, elige la persona. */
export function defaultEntry(events: EntryOption[]) {
  const free = events.filter((e) => !e.taken)
  return free.length === 1 ? free[0].event_id : null
}

/** Por qué ahora no puede elegir fecha: ya tiene QR para todas, o no hay ninguna con lugar. */
export function noEntryText(events: EntryOption[]) {
  return events.length > 0
    ? 'Ya tenés un QR para las fechas publicadas. Te guardamos esta entrada en Mi cuenta para la próxima.'
    : 'Te guardamos la entrada en Mi cuenta hasta que haya una fecha con lugar.'
}

export function RewardEntryPicker({
  events,
  value,
  onChange,
  disabled = false,
}: {
  events: EntryOption[]
  value: string | null
  onChange: (eventId: string) => void
  disabled?: boolean
}) {
  const name = useId()
  return (
    <fieldset className="rw-dates" disabled={disabled}>
      <legend>¿Para qué fecha?</legend>
      {events.map((event) => (
        <label key={event.event_id} className={`rw-date${event.taken ? ' is-off' : ''}`}>
          <input
            type="radio"
            name={name}
            value={event.event_id}
            checked={value === event.event_id}
            disabled={event.taken}
            onChange={() => onChange(event.event_id)}
          />
          <span className="rw-date-text">
            <span className="rw-date-name">{event.name}</span>
            <span className="rw-date-when">
              {formatShortDay(event.starts_at)} · {formatTime(event.starts_at)} h
              {event.taken ? ' · Ya tenés un QR' : ''}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
