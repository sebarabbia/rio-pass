'use client'

import { useRef, useState, type ReactNode } from 'react'
import { compressImage, formatBytes, type CompressedImage } from '@/lib/image'

type Props = {
  id: string
  label: ReactNode
  hint?: string
  /** Recorta la imagen al cuadrado y muestra la vista previa 1:1. */
  square?: boolean
  /** La imagen guardada (al editar). */
  currentUrl: string | null
  /** Campo del formulario que avisa que hay que quitar la guardada. */
  removeName: string
  removeLabel: string
  /** La imagen nueva lista para subir, o null si no hay. */
  onImage: (image: CompressedImage | null) => void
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
  onImage,
  onBusy,
}: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  const [removed, setRemoved] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lastPick = useRef(0)

  // La que se va a quitar se muestra apagada.
  const shown = picked ?? currentUrl
  const fading = !picked && removed

  function show(image: CompressedImage | null) {
    setPicked(image ? URL.createObjectURL(image.file) : null)
    onImage(image)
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

  return (
    <div className="pn-ev-flyer">
      <div className={`pn-ev-flyer-preview${square ? ' is-square' : ''}${fading ? ' is-removed' : ''}`}>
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
          aria-describedby={hint ? `${id}-help` : undefined}
          aria-invalid={error ? true : undefined}
        />
        {hint && (
          <p id={`${id}-help`} className="pn-hint">
            {hint}
          </p>
        )}
        <div className="pn-ev-flyer-state" role="status">
          {error && <p className="pn-error">{error}</p>}
          {(optimizing || info) && <p className="pn-hint">{optimizing ? 'Optimizando imagen…' : info}</p>}
        </div>
        {currentUrl && (
          <label className="pn-check">
            <input type="checkbox" name={removeName} checked={removed} onChange={(e) => setRemoved(e.target.checked)} />
            <span>{removeLabel}</span>
          </label>
        )}
      </div>
    </div>
  )
}
