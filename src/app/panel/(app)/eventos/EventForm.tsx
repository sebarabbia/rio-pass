'use client'

import Link from 'next/link'
import { useActionState, useRef, useState, useTransition, type FormEvent } from 'react'
import { LockIcon } from '@/components/SealedArt'
import { DEFAULT_ATTENDANCE_POINTS, DEFAULT_RRPP_CAP, DEFAULT_RRPP_QUOTA, DEFAULT_SECTORS, DEFAULT_VENUE, HINT_MAX, SECRET_EVENT_NAME } from '@/lib/event-defaults'
import { compressImage, formatBytes, type CompressedImage } from '@/lib/image'
import { createClient } from '@/lib/supabase/client'
import { saveEvent, type EventFormState } from './actions'

export type EventFormValues = {
  id: string
  name: string
  date: string
  startTime: string
  endTime: string
  description: string
  status: 'borrador' | 'publicado' | 'cancelado'
  flyerUrl: string | null
  venue: string
  quota: number
  cap: number | null
  capacity: number | null
  points: number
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
  cancelHref: string
}

export function EventForm({ initial, seasons, defaultSeasonId, cancelHref }: Props) {
  const [state, formAction] = useActionState<EventFormState, FormData>(saveEvent, {})
  const [isPending, startTransition] = useTransition()
  const [uploading, setUploading] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [flyerInfo, setFlyerInfo] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(initial?.flyerUrl ?? null)
  const [removeFlyer, setRemoveFlyer] = useState(false)
  const [locked, setLocked] = useState(initial?.locked ?? false)
  const flyer = useRef<CompressedImage | null>(null)
  const busy = uploading || optimizing || isPending
  const defaultSeason = initial ? (initial.seasonId ?? '') : (defaultSeasonId ?? seasons.find((s) => s.is_current)?.id ?? '')
  // Con "Quitar el flyer actual" marcado (y sin uno nuevo), la vista previa se apaga.
  const removingCurrent = removeFlyer && preview === (initial?.flyerUrl ?? null)

  // Cualquier foto sirve: se achica y recomprime en el celular antes de subirla.
  async function onFlyerChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    setLocalError(null)
    setFlyerInfo(null)
    flyer.current = null
    if (!file) return setPreview(initial?.flyerUrl ?? null)
    if (!file.type.startsWith('image/')) {
      e.target.value = ''
      return setLocalError('El flyer tiene que ser una imagen.')
    }
    setOptimizing(true)
    try {
      const result = await compressImage(file)
      flyer.current = result
      setPreview(URL.createObjectURL(result.file))
      setFlyerInfo(
        result.file.size < result.originalBytes
          ? `Optimizado: de ${formatBytes(result.originalBytes)} a ${formatBytes(result.file.size)}.`
          : `Listo (${formatBytes(result.file.size)}).`,
      )
    } catch {
      e.target.value = ''
      setPreview(initial?.flyerUrl ?? null)
      setLocalError('No se pudo abrir esa imagen. Probá exportarla como JPG o PNG.')
    } finally {
      setOptimizing(false)
    }
  }

  // El flyer se sube directo del navegador a Supabase Storage (las políticas RLS
  // verifican que seas organizador) y al servidor solo viaja su ruta. Así no
  // chocamos con el límite de tamaño de las Server Actions / Vercel.
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLocalError(null)
    const formData = new FormData(e.currentTarget)
    formData.delete('flyer')

    if (flyer.current) {
      setUploading(true)
      const { file, ext } = flyer.current
      const path = `${crypto.randomUUID()}.${ext}`
      const { error } = await createClient()
        .storage.from('event-flyers')
        .upload(path, file, { contentType: file.type, cacheControl: '31536000' })
      setUploading(false)
      if (error) return setLocalError('No se pudo subir el flyer. Revisá tu conexión y probá de nuevo.')
      formData.set('flyerPath', path)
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
          <div className="pn-ev-flyer">
            <div className={`pn-ev-flyer-preview${removingCurrent ? ' is-removed' : ''}`}>
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- vista previa local
                <img src={preview} alt="Vista previa del flyer" />
              ) : (
                <span>Sin flyer</span>
              )}
            </div>
            <div className="pn-field">
              <label htmlFor="flyer" className="pn-label">
                Flyer
              </label>
              <input id="flyer" name="flyer" type="file" className="pn-ev-file" accept="image/*" onChange={onFlyerChange} aria-describedby="flyer-help" />
              <p id="flyer-help" className="pn-hint" aria-live="polite">
                {optimizing ? 'Optimizando imagen…' : (flyerInfo ?? 'Cualquier imagen: se achica sola antes de subirse. Ideal vertical (4:5).')}
              </p>
              {initial?.flyerUrl && (
                <label className="pn-check">
                  <input type="checkbox" name="removeFlyer" checked={removeFlyer} onChange={(e) => setRemoveFlyer(e.target.checked)} />
                  <span>Quitar el flyer actual</span>
                </label>
              )}
            </div>
          </div>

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
            <div className="pn-field">
              <label htmlFor="sectors" className="pn-label">
                Sectores
              </label>
              <input id="sectors" name="sectors" maxLength={200} defaultValue={DEFAULT_SECTORS.join(', ')} aria-describedby="sectors-help" />
              <p id="sectors-help" className="pn-hint">
                Separados por coma. Se muestran en la web y se eligen al generar cada QR. Los precios y cupos se cargan después, en Entradas.
              </p>
            </div>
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
                Tope total de QR de RRPP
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
            Los QR por RRPP incluyen el suyo. Al llegar al tope (propios y regalados), nadie puede regalar más. Vacío es sin tope.
          </p>

          <div className="pn-field">
            <label htmlFor="points" className="pn-label">
              Puntos por venir
            </label>
            <input id="points" name="points" type="number" inputMode="numeric" min={0} max={1000} defaultValue={initial?.points ?? DEFAULT_ATTENDANCE_POINTS} required aria-describedby="points-help" />
            <p id="points-help" className="pn-hint">
              Se suman al validar el ingreso en la puerta (una vez por persona). Una fecha especial puede valer más.
            </p>
          </div>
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
