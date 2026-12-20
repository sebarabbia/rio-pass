'use client'

import Link from 'next/link'
import { useActionState, useRef, useState, useTransition, type FormEvent } from 'react'
import { LockIcon } from '@/components/SealedArt'
import { DEFAULT_RRPP_CAP, DEFAULT_RRPP_QUOTA, DEFAULT_VENUE, HINT_MAX, SECRET_EVENT_NAME, sectorSuggestions } from '@/lib/event-defaults'
import type { CompressedImage } from '@/lib/image'
import { createClient } from '@/lib/supabase/client'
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

export function EventForm({ initial, seasons, defaultSeasonId, sectorOptions = sectorSuggestions([]), cancelHref }: Props) {
  const [state, formAction] = useActionState<EventFormState, FormData>(saveEvent, {})
  const [isPending, startTransition] = useTransition()
  const [uploading, setUploading] = useState(false)
  const [optimizingFlyer, setOptimizingFlyer] = useState(false)
  const [optimizingSquare, setOptimizingSquare] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  // El original que queda a la vista: es lo que se recorta si no hay uno cuadrado.
  const [flyerPreview, setFlyerPreview] = useState<string | null>(initial?.flyerUrl ?? null)
  const [locked, setLocked] = useState(initial?.locked ?? false)
  const flyer = useRef<CompressedImage | null>(null)
  const flyerSquare = useRef<CompressedImage | null>(null)
  const optimizing = optimizingFlyer || optimizingSquare
  const busy = uploading || optimizing || isPending
  const defaultSeason = initial ? (initial.seasonId ?? '') : (defaultSeasonId ?? seasons.find((s) => s.is_current)?.id ?? '')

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
    const formData = new FormData(e.currentTarget)

    if (flyer.current || flyerSquare.current) {
      setUploading(true)
      const ok = await uploadFlyers(formData)
      setUploading(false)
      if (!ok) return setLocalError('No se pudo subir el flyer. Revisá tu conexión y probá de nuevo.')
    }

    startTransition(() => formAction(formData))
  }

  const error = localError ?? state.error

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
            <input id="name" name="name" maxLength={120} defaultValue={initial?.name} placeholder="Apertura de temporada" required />
          </div>

          <div className={`pn-ev-secret${locked ? ' is-on' : ''}`}>
            <label className="pn-check">
              <input type="checkbox" name="locked" checked={locked} onChange={(e) => setLocked(e.target.checked)} aria-describedby="locked-hint" />
              <span className="pn-ev-check-text">
                <span className="pn-ev-check-title">
                  <LockIcon /> Fecha secreta
                </span>
                <span id="locked-hint" className="pn-hint">
                  {locked
                    ? `En la web se ve como «${SECRET_EVENT_NAME}» con un candado: día, hora, lugar y la pista. El nombre, la descripción y el flyer de este formulario quedan guardados (solo los ven los organizadores) hasta que la reveles.`
                    : 'Para generar misterio: la fecha se ve en la web pero sin decir de qué se trata.'}
                </span>
              </span>
            </label>
            {locked && (
              <div className="pn-field">
                <label htmlFor="hint" className="pn-label">
                  Pista <span className="pn-ev-opt">(opcional)</span>
                </label>
                <input id="hint" name="hint" maxLength={HINT_MAX} defaultValue={initial?.hint} placeholder="Dejá los colores en casa." aria-describedby="hint-help" />
                <p id="hint-help" className="pn-hint">
                  Una frase corta que dé una idea sin decir la temática.
                </p>
              </div>
            )}
          </div>

          <div className="pn-ev-when-row">
            <div className="pn-field">
              <label htmlFor="date" className="pn-label">
                Fecha
              </label>
              <input id="date" name="date" type="date" defaultValue={initial?.date} required aria-describedby="when-help" />
            </div>
            <div className="pn-field">
              <label htmlFor="startTime" className="pn-label">
                Abre
              </label>
              <input id="startTime" name="startTime" type="time" defaultValue={initial?.startTime ?? '23:30'} required aria-describedby="when-help" />
            </div>
            <div className="pn-field">
              <label htmlFor="endTime" className="pn-label">
                Cierra <span className="pn-ev-opt">(opcional)</span>
              </label>
              <input id="endTime" name="endTime" type="time" defaultValue={initial?.endTime ?? ''} aria-describedby="when-help" />
            </div>
          </div>
          <p id="when-help" className="pn-hint">
            Hora de Argentina. Si cierra después de medianoche, se toma como el día siguiente.
          </p>

          <div className="pn-field">
            <label htmlFor="venue" className="pn-label">
              Lugar
            </label>
            <input id="venue" name="venue" maxLength={120} defaultValue={initial?.venue ?? DEFAULT_VENUE} required />
          </div>
        </section>

        <section className="pn-panel" aria-labelledby="ef-flyer">
          <h2 id="ef-flyer" className="pn-panel-title">
            Flyer y texto
          </h2>
          <FlyerField
            id="flyer"
            label="Flyer original"
            hint="Cualquier imagen: se achica sola antes de subirse. Ideal vertical (4:5). Se ve en la home y al compartir el link."
            currentUrl={initial?.flyerUrl ?? null}
            removeName="removeFlyer"
            removeLabel="Quitar el flyer actual"
            onImage={(image) => {
              flyer.current = image
            }}
            onPreview={setFlyerPreview}
            onBusy={setOptimizingFlyer}
          />
          <FlyerField
            id="flyerSquare"
            square
            label={
              <>
                Flyer cuadrado (para la página de la fecha) <span className="pn-ev-opt">(opcional)</span>
              </>
            }
            hint="Es lo primero que se ve en la página de la fecha. Si la imagen no es cuadrada, se recorta al centro."
            currentUrl={initial?.flyerSquareUrl ?? null}
            removeName="removeFlyerSquare"
            removeLabel="Quitar el flyer cuadrado actual"
            fallbackUrl={flyerPreview}
            fallbackNote="Sin uno cuadrado, en la página se usa el original recortado así, desde arriba."
            currentNotice={
              flyerPreview !== (initial?.flyerUrl ?? null)
                ? 'Cambiaste el flyer original y este cuadrado sigue siendo el de antes. Subí uno nuevo o quitalo.'
                : null
            }
            onImage={(image) => {
              flyerSquare.current = image
            }}
            onBusy={setOptimizingSquare}
          />

          <div className="pn-field">
            <label htmlFor="description" className="pn-label">
              Descripción <span className="pn-ev-opt">(opcional)</span>
            </label>
            <textarea id="description" name="description" rows={6} maxLength={4000} defaultValue={initial?.description} placeholder="Line-up, dress code, info útil…" />
          </div>
        </section>
      </div>

      <div className="pn-ev-form-side">
        <section className="pn-panel" aria-labelledby="ef-entradas">
          <h2 id="ef-entradas" className="pn-panel-title">
            Entradas y RRPP
          </h2>
          {initial ? (
            <p className="pn-notice is-info">
              Los sectores, precios y cupos se manejan en{' '}
              <Link href={`/panel/eventos/${initial.id}/entradas`} className="pn-link">
                Entradas
              </Link>
              .
            </p>
          ) : (
            <SectorPicker suggestions={sectorOptions} />
          )}

          <div className="pn-field">
            <label htmlFor="capacity" className="pn-label">
              Capacidad del lugar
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
              aria-describedby="capacity-help"
            />
            <p id="capacity-help" className="pn-hint">
              Cuántas personas entran. Es solo de referencia: el Resumen muestra cuántos lugares quedan. Vacío si no la sabés.
            </p>
          </div>

          <div className="pn-ev-pair">
            <div className="pn-field">
              <label htmlFor="quota" className="pn-label">
                QR por RRPP
              </label>
              <input id="quota" name="quota" type="number" inputMode="numeric" min={0} max={1000} defaultValue={initial?.quota ?? DEFAULT_RRPP_QUOTA} required aria-describedby="quota-help" />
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
                aria-describedby="quota-help"
              />
            </div>
          </div>
          <p id="quota-help" className="pn-hint">
            Los QR por RRPP incluyen el suyo. El tope suma los QR de RRPP (propios y regalados) y las entradas canjeadas con
            puntos: al llegar, no se puede regalar ni canjear más. Vacío es sin tope.
          </p>

          <p className="pn-hint">
            Los puntos que suma cada persona son iguales en todas las fechas: se cambian en{' '}
            <Link href="/panel/puntos/reglas" className="pn-link">
              Reglas de puntos
            </Link>
            .
          </p>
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
            <select id="status" name="status" defaultValue={initial?.status ?? 'borrador'} aria-describedby={initial ? 'status-hint' : undefined}>
              <option value="borrador">Borrador (no se ve en la web)</option>
              <option value="publicado">Publicada (visible para todos)</option>
              <option value="cancelado">Cancelada (no se ve en la web)</option>
            </select>
            {initial && (
              <span id="status-hint" className="pn-hint">
                Al cancelarla, las entradas canjeadas se anulan y los puntos vuelven solos. Las compras se devuelven desde
                Vendidas y cortesías.
              </span>
            )}
          </div>
        </section>
      </div>

      <div className="pn-ev-form-foot">
        {error && (
          <p className="pn-error" role="alert">
            {error}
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
