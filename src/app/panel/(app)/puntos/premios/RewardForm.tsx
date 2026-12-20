'use client'

import { useEffect, useId, useState, useTransition, type ChangeEvent, type FormEvent } from 'react'
import { toast } from '@/components/Toast'
import { compressImage, formatBytes, type CompressedImage } from '@/lib/image'
import { REWARD_PHOTOS_BUCKET, rewardPhotoUrl, type RewardKind } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/client'
import { saveReward } from './actions'
import { KIND_HINT, KIND_LABEL, KINDS, parseReward, type Reward } from './fields'

type Props = {
  /** El premio a editar; sin él, es un alta. */
  reward?: Reward
  /** Orden sugerido para un premio nuevo (al final de la lista). */
  nextOrder?: number
  /** Se llama al guardar y al cancelar. */
  onDone: () => void
}

// Los redirect() de Next viajan como errores con este prefijo: hay que dejarlos pasar.
function isNextControlFlow(err: unknown) {
  return typeof err === 'object' && err !== null && 'digest' in err && String(err.digest).startsWith('NEXT_')
}

export function RewardForm({ reward, nextOrder = 0, onDone }: Props) {
  const uid = useId()
  const [kind, setKind] = useState<RewardKind>(reward?.kind ?? 'retiro')
  const [photo, setPhoto] = useState<{ image: CompressedImage; url: string } | null>(null)
  const [removed, setRemoved] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const busy = optimizing || uploading || isPending
  const savedUrl = removed ? null : rewardPhotoUrl(reward?.photo_path ?? null)
  const preview = photo?.url ?? savedUrl

  // La vista previa es una URL del navegador: se libera al cambiarla o al cerrar.
  useEffect(() => {
    if (!photo) return
    return () => URL.revokeObjectURL(photo.url)
  }, [photo])

  async function onPhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    setError(null)
    setOptimizing(true)
    try {
      if (!file.type.startsWith('image/')) throw new Error('No es una imagen')
      const image = await compressImage(file, { square: true })
      setPhoto({ image, url: URL.createObjectURL(image.file) })
    } catch {
      setError('No se pudo abrir esa foto. Probá exportarla como JPG o PNG.')
    } finally {
      input.value = '' // así se puede volver a elegir el mismo archivo
      setOptimizing(false)
    }
  }

  function clearPhoto() {
    setPhoto(null)
    setRemoved(true)
  }

  // Con onSubmit (y no action=) para que el formulario no se vacíe si hay un error.
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const fail = (message: string, field?: string) => {
      setError(message)
      const input = field ? form.elements.namedItem(field) : null
      if (input instanceof HTMLElement) input.focus()
    }
    setError(null)

    // Un número o una hora a medio escribir llega vacío: sin esto, "1,5" de stock sería "sin límite".
    const broken = Array.from(form.elements).find((el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.badInput)
    if (broken) return fail('Hay un número o una hora a medio completar.', broken.name)

    const formData = new FormData(form)
    const parsed = parseReward(formData)
    if (parsed.error !== undefined) return fail(parsed.error, parsed.field)

    // La foto se sube directo del navegador a Storage (RLS verifica que seas organizador)
    // y al servidor solo viaja su ruta.
    if (photo) {
      setUploading(true)
      const { file, ext } = photo.image
      const path = `${crypto.randomUUID()}.${ext}`
      const { error: uploadError } = await createClient()
        .storage.from(REWARD_PHOTOS_BUCKET)
        .upload(path, file, { contentType: file.type, cacheControl: '31536000' })
      setUploading(false)
      if (uploadError) return fail('No se pudo subir la foto. Revisá tu conexión y probá de nuevo.')
      formData.set('photoPath', path)
    } else if (removed) {
      formData.set('removePhoto', 'on')
    }

    startTransition(async () => {
      try {
        const result = await saveReward(formData)
        if (result.error) return fail(result.error, result.field)
        toast(reward ? 'Premio guardado' : 'Premio creado')
        onDone()
      } catch (err) {
        if (isNextControlFlow(err)) throw err
        setError('Se cortó la conexión y puede que se haya guardado. Recargá la página antes de probar de nuevo.')
      }
    })
  }

  return (
    <form onSubmit={onSubmit} className="pn-form gn-reward-form" noValidate>
      {reward && (
        <>
          <input type="hidden" name="id" value={reward.id} />
          <input type="hidden" name="stockBefore" value={reward.stock ?? ''} />
        </>
      )}

      <div className="gn-reward-main">
        <div className="gn-photo">
          <div className="gn-photo-preview">
            {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local */}
            {preview ? <img src={preview} alt="Vista previa de la foto del premio" /> : <span>Sin foto</span>}
          </div>
          <div className="gn-photo-actions">
            <input
              id={`${uid}-photo`}
              type="file"
              className="gn-sr"
              accept="image/*"
              onChange={onPhotoChange}
              disabled={busy}
              aria-describedby={`${uid}-photo-hint`}
            />
            <label htmlFor={`${uid}-photo`} className="pn-btn is-secondary gn-photo-pick" aria-disabled={busy}>
              {preview ? 'Cambiar foto' : 'Elegir foto'}
            </label>
            {preview && (
              <button type="button" className="pn-btn is-ghost" onClick={clearPhoto} disabled={busy}>
                Quitar foto
              </button>
            )}
          </div>
          <p id={`${uid}-photo-hint`} className="pn-hint" aria-live="polite">
            {optimizing
              ? 'Preparando la foto…'
              : photo
                ? `Lista (${formatBytes(photo.image.file.size)}). Se sube al guardar.`
                : 'Se recorta cuadrada, desde el centro.'}
          </p>
        </div>

        <div className="pn-form">
          <div className="pn-field">
            <label htmlFor={`${uid}-name`} className="pn-label">
              Nombre
            </label>
            <input id={`${uid}-name`} name="name" maxLength={60} defaultValue={reward?.name} placeholder="Cerveza Miller" autoComplete="off" required />
          </div>
          <div className="pn-field">
            <label htmlFor={`${uid}-points`} className="pn-label">
              Puntos que vale
            </label>
            <input
              id={`${uid}-points`}
              name="points"
              type="number"
              inputMode="numeric"
              min={1}
              max={100000}
              step={1}
              defaultValue={reward?.points}
              placeholder="120"
              required
            />
          </div>
          <div className="pn-field">
            <label htmlFor={`${uid}-kind`} className="pn-label">
              Tipo
            </label>
            <select
              id={`${uid}-kind`}
              name="kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as RewardKind)}
              aria-describedby={`${uid}-kind-hint`}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <p id={`${uid}-kind-hint`} className="pn-hint" aria-live="polite">
              {KIND_HINT[kind]}
            </p>
          </div>

          {kind === 'retiro' && (
            <div className="pn-field">
              <div className="gn-window">
                <div className="pn-field">
                  <label htmlFor={`${uid}-start`} className="pn-label">
                    Desde
                  </label>
                  <input
                    id={`${uid}-start`}
                    name="windowStart"
                    type="time"
                    defaultValue={reward ? (reward.window_start?.slice(0, 5) ?? '') : '02:00'}
                    aria-describedby={`${uid}-window-hint`}
                  />
                </div>
                <div className="pn-field">
                  <label htmlFor={`${uid}-end`} className="pn-label">
                    Hasta
                  </label>
                  <input
                    id={`${uid}-end`}
                    name="windowEnd"
                    type="time"
                    defaultValue={reward ? (reward.window_end?.slice(0, 5) ?? '') : '04:00'}
                    aria-describedby={`${uid}-window-hint`}
                  />
                </div>
              </div>
              <p id={`${uid}-window-hint`} className="pn-hint">
                En este horario se canjea y se retira. Puede cruzar la medianoche. Dejá las dos vacías para que sea toda la noche.
              </p>
            </div>
          )}

          {kind === 'descuento' && (
            <div className="pn-field">
              <label htmlFor={`${uid}-percent`} className="pn-label">
                Porcentaje de descuento
              </label>
              <input
                id={`${uid}-percent`}
                name="discountPercent"
                type="number"
                inputMode="numeric"
                min={5}
                max={90}
                step={1}
                defaultValue={reward?.discount_percent ?? ''}
                placeholder="20"
                aria-describedby={`${uid}-percent-hint`}
                required
              />
              <p id={`${uid}-percent-hint`} className="pn-hint">
                De 5 a 90.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="pn-field">
        <label htmlFor={`${uid}-description`} className="pn-label">
          Descripción corta
        </label>
        <textarea
          id={`${uid}-description`}
          name="description"
          className="gn-short"
          rows={2}
          maxLength={200}
          defaultValue={reward?.description}
          placeholder="Mostrá el QR en la puerta y te damos el ticket para la barra."
          aria-describedby={`${uid}-description-hint`}
        />
        <p id={`${uid}-description-hint`} className="pn-hint">
          Opcional, hasta 200 caracteres. La ven los clientes.
        </p>
      </div>

      <div className="pn-form-row">
        <div className="pn-field">
          <label htmlFor={`${uid}-stock`} className="pn-label">
            Stock
          </label>
          <input
            id={`${uid}-stock`}
            name="stock"
            type="number"
            inputMode="numeric"
            min={0}
            max={1000000}
            step={1}
            defaultValue={reward?.stock ?? ''}
            placeholder="Sin límite"
            aria-describedby={`${uid}-stock-hint`}
          />
          <p id={`${uid}-stock-hint`} className="pn-hint">
            Vacío es sin límite. Baja solo con cada canje.
          </p>
        </div>
        {kind !== 'caja' && (
          <div className="pn-field">
            <label htmlFor={`${uid}-weight`} className="pn-label">
              Qué tan seguido sale en la caja sorpresa
            </label>
            <input
              id={`${uid}-weight`}
              name="cajaWeight"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              step={1}
              defaultValue={reward?.caja_weight ?? 0}
              aria-describedby={`${uid}-weight-hint`}
              required
            />
            <p id={`${uid}-weight-hint`} className="pn-hint">
              De 0 a 1000. Con 0 no sale; con el doble que otro premio, sale el doble de veces.
            </p>
          </div>
        )}
        <div className="pn-field">
          <label htmlFor={`${uid}-order`} className="pn-label">
            Orden
          </label>
          <input
            id={`${uid}-order`}
            name="sortOrder"
            type="number"
            inputMode="numeric"
            min={0}
            max={9999}
            step={1}
            defaultValue={reward?.sort_order ?? nextOrder}
            aria-describedby={`${uid}-order-hint`}
            required
          />
          <p id={`${uid}-order-hint`} className="pn-hint">
            El número más bajo aparece primero.
          </p>
        </div>
      </div>

      <label className="pn-check">
        <input type="checkbox" name="isActive" defaultChecked={reward?.is_active ?? true} />
        <span>Activo: se ve en la web y se puede canjear</span>
      </label>

      {error && (
        <p className="pn-error" role="alert">
          {error}
        </p>
      )}
      <div className="pn-actions">
        <button type="submit" className="pn-btn" disabled={busy} aria-busy={busy}>
          {optimizing ? 'Preparando la foto…' : uploading ? 'Subiendo la foto…' : isPending ? 'Guardando…' : reward ? 'Guardar cambios' : 'Crear premio'}
        </button>
        <button type="button" className="pn-btn is-ghost" onClick={onDone} disabled={uploading || isPending}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
