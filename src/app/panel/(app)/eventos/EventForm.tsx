'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from 'react'
import { LockIcon } from '@/components/SealedArt'
import { toast } from '@/components/Toast'
import { DEFAULT_RRPP_CAP, DEFAULT_RRPP_QUOTA, DEFAULT_VENUE, HINT_MAX, SECRET_EVENT_NAME, sectorSuggestions } from '@/lib/event-defaults'
import { fromLocalInputs, TIME_ZONE } from '@/lib/format'
import type { CompressedImage } from '@/lib/image'
import { createClient } from '@/lib/supabase/client'
import { isNextControlFlow } from '../../_components/next-flow'
import { saveEvent, type EventFormState } from './actions'
import { FlyerField } from './FlyerField'
import { SectorPicker } from './SectorPicker'

export type EventFormValues = {
  id: string
  name: string
  date: string
  startTime: string
  endTime: string
  description: string
  status: 'borrador' | 'publicado' | 'cancelado'
  flyerUrl: string | null
  flyerSquareUrl: string | null
  venue: string
  quota: number
  cap: number | null
  capacity: number | null
  seasonId: string | null
  locked: boolean
  hint: string
}

type Season = { id: string; name: string; is_current: boolean }

type Props = {
  /** Al editar: los valores reales (en una fecha secreta, los guardados aparte). */
  initial?: EventFormValues
  seasons: Season[]
  /** Al crear: la temporada elegida de entrada ('' = sin temporada). Si falta, la actual. */
  defaultSeasonId?: string
  /** Al crear: sectores que se ofrecen para tildar. */
  sectorOptions?: string[]
  cancelHref: string
}

const DAY = 24 * 60 * 60 * 1000
const weekday = new Intl.DateTimeFormat('es-AR', { timeZone: TIME_ZONE, weekday: 'long' })

/** Si abre de madrugada, de qué noche es: cargar la 01:00 con el día de la noche la adelanta una fecha entera. */
function earlyNotice(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time || time >= '06:00') return null
  const noon = new Date(fromLocalInputs(date, '12:00')).getTime()
  const day = (offset: number) => weekday.format(noon + offset * DAY)
  return `Las ${time} del ${day(0)} es la noche del ${day(-1)}. Si es la noche del ${day(0)}, poné ${day(1)}.`
}

/** Cambios de estado que se pagan caro si fueron un toque de más. */
function statusQuestion(initial: EventFormValues, next: FormDataEntryValue | null) {
  if (next === initial.status) return null
  if (next === 'cancelado') {
    return `¿Cancelar «${initial.name}»? Sale de la web y se anulan las entradas canjeadas (los puntos vuelven solos). Las compras las devolvés vos desde Ventas.`
  }
  if (initial.status === 'publicado') return `¿Sacar «${initial.name}» de la web? Se deja de vender y no aparece en la puerta.`
  return null
}

/** Lo que hay que corregir, al lado del campo. */
function FieldError({ field, problem }: { field: string; problem: EventFormState }) {
  if (problem.field !== field) return null
  return (
    <p id={`${field}-error`} className="pn-error" role="alert">
      {problem.error}
    </p>
  )
}

export function EventForm({ initial, seasons, defaultSeasonId, sectorOptions = sectorSuggestions([]), cancelHref }: Props) {
  const [state, formAction] = useActionState<EventFormState, FormData>(async (prev, formData) => {
    try {
      const next = await saveEvent(prev, formData)
      if (next.saved) toast('Cambios guardados')
      return next
    } catch (err) {
      if (isNextControlFlow(err)) {
        // Al crear, la acción redirige a la fecha nueva (y no al ingreso, si se venció la sesión).
        if (err.digest.includes(';/panel/eventos/')) toast('Fecha creada')
        throw err
      }
      return { error: 'No se pudo guardar. Revisá tu conexión y probá de nuevo: lo que escribiste sigue acá.' }
    }
  }, {})
  const [isPending, startTransition] = useTransition()
  const [uploading, setUploading] = useState(false)
  const [optimizingFlyer, setOptimizingFlyer] = useState(false)
  const [optimizingSquare, setOptimizingSquare] = useState(false)
  const [localError, setLocalError] = useState<EventFormState | null>(null)
  const [locked, setLocked] = useState(initial?.locked ?? false)
  const [date, setDate] = useState(initial?.date ?? '')
  const [startTime, setStartTime] = useState(initial?.startTime ?? '23:30')
  const flyer = useRef<CompressedImage | null>(null)
  const flyerSquare = useRef<CompressedImage | null>(null)
  const optimizing = optimizingFlyer || optimizingSquare
  const busy = uploading || optimizing || isPending
  const defaultSeason = initial ? (initial.seasonId ?? '') : (defaultSeasonId ?? seasons.find((s) => s.is_current)?.id ?? '')

  const problem = localError ?? state
  const early = earlyNotice(date, startTime)
  /** Marca el campo que hay que corregir y lo une a su error. */
  const check = (id: string, note?: string) => {
    const wrong = problem.field === id
    return { 'aria-invalid': wrong || undefined, 'aria-describedby': [wrong && `${id}-error`, note].filter(Boolean).join(' ') || undefined }
  }

  // El botón de guardar queda dos pantallas más abajo: con un error se vuelve al campo.
  useEffect(() => {
    const input = problem.field ? document.getElementById(problem.field) : null
    input?.focus({ preventScroll: true })
    input?.scrollIntoView({ block: 'center' })
  }, [problem])

  // Los flyers se suben directo del navegador a Supabase Storage (las políticas RLS
  // verifican que seas organizador) y al servidor solo viajan sus rutas. Así no
  // chocamos con el límite de tamaño de las Server Actions / Vercel.
  async function uploadFlyers(formData: FormData) {
    const images = [
      { field: 'flyerPath', image: flyer.current },
      { field: 'flyerSquarePath', image: flyerSquare.current },
    ]
    const storage = createClient().storage.from('event-flyers')
    const uploaded: string[] = []
    for (const { field, image } of images) {
      if (!image) continue
      const path = `${crypto.randomUUID()}.${image.ext}`
      const { error } = await storage.upload(path, image.file, { contentType: image.file.type, cacheControl: '31536000' })
      if (error) {
        if (uploaded.length > 0) await storage.remove(uploaded) // que no quede una suelta
        return false
      }
      uploaded.push(path)
      formData.set(field, path)
    }
    return true
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLocalError(null)
    // Un número o una hora a medio escribir viaja vacío: sin esto, el tope quedaría "sin tope".
    const broken = Array.from(e.currentTarget.elements).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.badInput)
    if (broken) return setLocalError({ error: 'Quedó a medio completar.', field: broken.id })

    const formData = new FormData(e.currentTarget)
    const question = initial && statusQuestion(initial, formData.get('status'))
    if (question && !confirm(question)) return

    if (flyer.current || flyerSquare.current) {
      setUploading(true)
      const ok = await uploadFlyers(formData)
      setUploading(false)
      if (!ok) return setLocalError({ error: 'No se pudo subir el flyer. Revisá tu conexión y probá de nuevo.' })
    }

    startTransition(() => formAction(formData))
  }

  return (
    <form onSubmit={onSubmit} className="pn-ev-form" noValidate>
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <div className="pn-ev-form-main">
        <section className="pn-panel" aria-labelledby="ef-fecha">
          <h2 id="ef-fecha" className="pn-panel-title">
            La fecha
          </h2>
          <div className="pn-field">
            <label htmlFor="name" className="pn-label">
              Nombre
            </label>
            <input id="name" name="name" maxLength={120} defaultValue={initial?.name} placeholder="Apertura de temporada" required {...check('name')} />
            <FieldError field="name" problem={problem} />
          </div>

          <div className={`pn-ev-secret${locked ? ' is-on' : ''}`}>
            <label className="pn-check">
              <input type="checkbox" name="locked" checked={locked} onChange={(e) => setLocked(e.target.checked)} aria-describedby={locked ? 'locked-hint' : undefined} />
              <span className="pn-ev-check-text">
                <span className="pn-ev-check-title">
                  <LockIcon /> Fecha secreta
                </span>
                {locked && (
                  <span id="locked-hint" className="pn-hint">
                    En la web se ve como «{SECRET_EVENT_NAME}» hasta que la reveles.
                  </span>
                )}
              </span>
            </label>
            {locked && (
              <div className="pn-field">
                <label htmlFor="hint" className="pn-label">
                  Pista <span className="pn-ev-opt">(opcional)</span>
                </label>
                <input id="hint" name="hint" maxLength={HINT_MAX} defaultValue={initial?.hint} placeholder="Dejá los colores en casa." {...check('hint')} />
                <FieldError field="hint" problem={problem} />
              </div>
            )}
          </div>

          <div className="pn-ev-when-row">
            <div className="pn-field">
              <label htmlFor="date" className="pn-label">
                Fecha
              </label>
              <input id="date" name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required {...check('date', 'when-note')} />
            </div>
            <div className="pn-field">
              <label htmlFor="startTime" className="pn-label">
                Abre
              </label>
              <input id="startTime" name="startTime" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required {...check('startTime', 'when-note')} />
            </div>
            <div className="pn-field">
              <label htmlFor="endTime" className="pn-label">
                Cierra <span className="pn-ev-opt">(opcional)</span>
              </label>
              <input id="endTime" name="endTime" type="time" defaultValue={initial?.endTime ?? ''} {...check('endTime')} />
            </div>
          </div>
          <div id="when-note" className="pn-ev-when-note" role="status">
            {early && <p className="pn-notice">{early}</p>}
          </div>
          <FieldError field="date" problem={problem} />
          <FieldError field="startTime" problem={problem} />
          <FieldError field="endTime" problem={problem} />

          <div className="pn-field">
            <label htmlFor="venue" className="pn-label">
              Lugar
            </label>
            <input id="venue" name="venue" maxLength={120} defaultValue={initial?.venue ?? DEFAULT_VENUE} required {...check('venue')} />
            <FieldError field="venue" problem={problem} />
          </div>
        </section>

        <section className="pn-panel" aria-labelledby="ef-flyer">
          <h2 id="ef-flyer" className="pn-panel-title">
            Flyer y texto
          </h2>
          <FlyerField
            id="flyer"
            label={
              <>
                Flyer <span className="pn-ev-opt">(vertical, 4:5)</span>
              </>
            }
            currentUrl={initial?.flyerUrl ?? null}
            removeName="removeFlyer"
            removeLabel="Quitar el flyer actual"
            onImage={(image) => {
              flyer.current = image
            }}
            onBusy={setOptimizingFlyer}
          />
          <FlyerField
            id="flyerSquare"
            square
            label={
              <>
                Flyer cuadrado <span className="pn-ev-opt">(opcional)</span>
              </>
            }
            hint="Solo se usa si no hay flyer vertical."
            currentUrl={initial?.flyerSquareUrl ?? null}
            removeName="removeFlyerSquare"
            removeLabel="Quitar el flyer cuadrado actual"
            onImage={(image) => {
              flyerSquare.current = image
            }}
            onBusy={setOptimizingSquare}
          />

          <div className="pn-field">
            <label htmlFor="description" className="pn-label">
              Descripción <span className="pn-ev-opt">(opcional)</span>
            </label>
            <textarea id="description" name="description" rows={6} maxLength={4000} defaultValue={initial?.description} placeholder="Line-up, dress code, info útil…" {...check('description')} />
            <FieldError field="description" problem={problem} />
          </div>
        </section>
      </div>

      <div className="pn-ev-form-side">
        <section className="pn-panel" aria-labelledby="ef-entradas">
          <h2 id="ef-entradas" className="pn-panel-title">
            Sectores y RRPP
          </h2>
          {initial ? (
            <p>
              Los precios y cupos se cambian en{' '}
              <Link href={`/panel/eventos/${initial.id}/entradas`} className="pn-link">
                Sectores
              </Link>
              .
            </p>
          ) : (
            <>
              <SectorPicker suggestions={sectorOptions} />
              <FieldError field="sector-otro" problem={problem} />
            </>
          )}

          <div className="pn-field">
            <label htmlFor="capacity" className="pn-label">
              Capacidad del lugar <span className="pn-ev-opt">(opcional)</span>
            </label>
            <input
              id="capacity"
              name="capacity"
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              defaultValue={initial?.capacity ?? ''}
              placeholder="Sin dato"
              {...check('capacity')}
            />
            <FieldError field="capacity" problem={problem} />
          </div>

          <div className="pn-ev-pair">
            <div className="pn-field">
              <label htmlFor="quota" className="pn-label">
                QR por RRPP
              </label>
              <input id="quota" name="quota" type="number" inputMode="numeric" min={0} max={1000} defaultValue={initial?.quota ?? DEFAULT_RRPP_QUOTA} required {...check('quota', 'quota-help')} />
            </div>
            <div className="pn-field">
              <label htmlFor="cap" className="pn-label">
                Tope de QR sin cargo
              </label>
              <input
                id="cap"
                name="cap"
                type="number"
                inputMode="numeric"
                min={0}
                max={100000}
                defaultValue={initial ? (initial.cap ?? '') : DEFAULT_RRPP_CAP}
                placeholder="Sin tope"
                {...check('cap', 'quota-help')}
              />
            </div>
          </div>
          <p id="quota-help" className="pn-hint">
            Los QR por RRPP incluyen el suyo. Tope vacío = sin tope.
          </p>
          <FieldError field="quota" problem={problem} />
          <FieldError field="cap" problem={problem} />
        </section>

        <section className="pn-panel" aria-labelledby="ef-publicacion">
          <h2 id="ef-publicacion" className="pn-panel-title">
            Publicación
          </h2>
          <div className="pn-field">
            <label htmlFor="seasonId" className="pn-label">
              Temporada
            </label>
            <select id="seasonId" name="seasonId" defaultValue={defaultSeason}>
              <option value="">Sin temporada</option>
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.is_current ? ' (actual)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="pn-field">
            <label htmlFor="status" className="pn-label">
              Estado
            </label>
            <select id="status" name="status" defaultValue={initial?.status ?? 'borrador'}>
              <option value="borrador">Borrador (no se ve en la web)</option>
              <option value="publicado">Publicada (visible para todos)</option>
              <option value="cancelado">Cancelada (no se ve en la web)</option>
            </select>
          </div>
        </section>
      </div>

      <div className="pn-ev-form-foot">
        {problem.error && !problem.field && (
          <p className="pn-error" role="alert">
            {problem.error}
          </p>
        )}
        <div className="pn-actions">
          <button type="submit" className="pn-btn" disabled={busy} aria-busy={busy}>
            {optimizing ? 'Optimizando…' : uploading ? 'Subiendo flyer…' : isPending ? 'Guardando…' : initial ? 'Guardar cambios' : 'Crear fecha'}
          </button>
          <Link href={cancelHref} className="pn-btn is-ghost">
            Cancelar
          </Link>
        </div>
      </div>
    </form>
  )
}
