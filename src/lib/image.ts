// Optimización de imágenes en el navegador (antes de subirlas a Storage).

const MAX_SIDE = 1600 // px del lado más largo: un flyer a todo el ancho de un celular nítido usa unos 1290
// El plan gratis de Supabase da 5 GB de imágenes por mes: a 250 KB, un flyer se baja unas 20.000 veces.
const TARGET_BYTES = 250 * 1024
const QUALITIES = [0.86, 0.8, 0.74, 0.68]

export type CompressedImage = { file: File; ext: 'webp' | 'jpg'; originalBytes: number }

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la imagen'))
    }
    img.src = url
  })
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * Achica y recomprime una imagen hasta que pese menos de ~250 KB.
 * Con `square` la recorta al cuadrado central (flyer cuadrado, fotos de premios).
 * Prefiere WebP (más liviano); si el navegador no lo sabe generar, usa JPEG.
 * Lanza un error si el navegador no puede abrir el formato (p. ej. HEIC en Chrome).
 */
export async function compressImage(input: File, { square = false }: { square?: boolean } = {}): Promise<CompressedImage> {
  const img = await loadImage(input)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  const crop = square
    ? { x: (img.naturalWidth - side) / 2, y: (img.naturalHeight - side) / 2, width: side, height: side }
    : { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight }
  let scale = Math.min(1, MAX_SIDE / Math.max(crop.width, crop.height))

  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(crop.width * scale))
    canvas.height = Math.max(1, Math.round(crop.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No se pudo procesar la imagen')
    ctx.fillStyle = '#ffffff' // por si es un PNG con transparencia
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)

    for (const quality of QUALITIES) {
      let blob = await toBlob(canvas, 'image/webp', quality)
      let ext: 'webp' | 'jpg' = 'webp'
      if (!blob || blob.type !== 'image/webp') {
        blob = await toBlob(canvas, 'image/jpeg', quality)
        ext = 'jpg'
      }
      if (blob && blob.size <= TARGET_BYTES) {
        return { file: new File([blob], `flyer.${ext}`, { type: blob.type }), ext, originalBytes: input.size }
      }
    }
    scale *= 0.88 // todavía pesada: se achica un poco más y se reintenta
  }
  throw new Error('No se pudo achicar la imagen lo suficiente')
}

export function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.round(bytes / 1024)} KB`
}
