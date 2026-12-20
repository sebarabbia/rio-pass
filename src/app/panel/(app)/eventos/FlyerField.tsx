'use client'

import { useRef, useState, type ReactNode } from 'react'
import { compressImage, formatBytes, type CompressedImage } from '@/lib/image'

type Props = {
  id: string
  label: ReactNode
  hint: string
  /** Recorta la imagen al cuadrado y muestra la vista previa 1:1. */
  square?: boolean
  /** La imagen guardada (al editar). */
  currentUrl: string | null
  /** Campo del formulario que avisa que hay que quitar la guardada. */
  removeName: string
  removeLabel: string
  /** Lo que se ve en la web si no hay una propia (el original recortado). */
  fallbackUrl?: string | null
  fallbackNote?: string
  /** Aviso mientras siga en uso la guardada. */
  currentNotice?: string | null
  /** La imagen nueva lista para subir, o null si no hay. */
  onImage: (image: CompressedImage | null) => void
  /** La imagen propia que queda a la vista: la nueva, la guardada o ninguna. */
  onPreview?: (url: string | null) => void
  onBusy: (busy: boolean) => void
}

/** Elegir una imagen para la fecha: la optimiza en el navegador y muestra cómo queda. */
export function FlyerField({
  id,
  label,
  hint,
  square = false,
  currentUrl,
  removeName,
  removeLabel,
  fallbackUrl = null,
  fallbackNote,
  currentNotice,
  onImage,
  onPreview,
  onBusy,
}: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  const [removed, setRemoved] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lastPick = useRef(0)

  const own = picked ?? (removed ? null : currentUrl)
  // Sin reemplazo a la vista, la que se va a quitar se muestra apagada.
  const shown = own ?? fallbackUrl ?? currentUrl
  const usesFallback = !own && shown !== null && shown === fallbackUrl

  function show(image: CompressedImage | null) {
    const url = image ? URL.createObjectURL(image.file) : null
    setPicked(url)
    onImage(image)
    onPreview?.(url ?? (removed ? null : currentUrl))
  }

  // Cualquier foto sirve: se achica y recomprime en el celular antes de subirla.
  async function onFile(input: HTMLInputElement) {
    const file = input.files?.[0]
    const pick = ++lastPick.current
    setError(null)
    setInfo(null)
    show(null)
    if (file && !file.type.startsWith('image/')) {
      input.value = ''
      setError('El flyer tiene que ser una imagen.')
    }
    const valid = Boolean(file?.type.startsWith('image/'))
    setOptimizing(valid)
    onBusy(valid)
    if (!file || !valid) return
    try {
      const result = await compressImage(file, { square })
      if (pick !== lastPick.current) return // ya se eligió otra
      show(result)
      setInfo(
        result.file.size < result.originalBytes
          ? `Optimizado: de ${formatBytes(result.originalBytes)} a ${formatBytes(result.file.size)}.`
          : `Listo (${formatBytes(result.file.size)}).`,
      )
    } catch {
      if (pick !== lastPick.current) return
      input.value = ''
      setError('No se pudo abrir esa imagen. Probá exportarla como JPG o PNG.')
    }
    setOptimizing(false)
    onBusy(false)
  }

  function onRemove(checked: boolean) {
    setRemoved(checked)
    onPreview?.(picked ?? (checked ? null : currentUrl))
  }

  return (
    <div className="pn-ev-flyer">
      <div className={`pn-ev-flyer-preview${square ? ' is-square' : ''}${!own && shown && !usesFallback ? ' is-removed' : ''}`}>
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa local
          <img src={shown} alt={square ? 'Vista previa del flyer cuadrado' : 'Vista previa del flyer'} />
        ) : (
          <span>Sin flyer</span>
        )}
      </div>
      <div className="pn-field">
        <label htmlFor={id} className="pn-label">
          {label}
        </label>
        {/* Sin name: la imagen se sube aparte y al servidor solo viaja su ruta. */}
        <input
          id={id}
          type="file"
          className="pn-ev-file"
          accept="image/*"
          onChange={(e) => onFile(e.target)}
          aria-describedby={`${id}-help`}
          aria-invalid={error ? true : undefined}
        />
        <p id={`${id}-help`} className="pn-hint">
          {hint}
        </p>
        <div className="pn-ev-flyer-state" role="status">
          {error && <p className="pn-error">{error}</p>}
          {(optimizing || info) && <p className="pn-hint">{optimizing ? 'Optimizando imagen…' : info}</p>}
          {usesFallback && !optimizing && <p className="pn-hint">{fallbackNote}</p>}
          {currentNotice && currentUrl && own === currentUrl && !optimizing && <p className="pn-notice">{currentNotice}</p>}
        </div>
        {currentUrl && (
          <label className="pn-check">
            <input type="checkbox" name={removeName} checked={removed} onChange={(e) => onRemove(e.target.checked)} />
            <span>{removeLabel}</span>
          </label>
        )}
      </div>
    </div>
  )
}
