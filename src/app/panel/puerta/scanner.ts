/**
 * Cámara y lector de QR de la puerta.
 *
 * - Pide buena resolución: por defecto los celulares dan 640x480 y un QR a 40 cm no se llega a leer.
 * - Lee con ZXing (viene con la app, funciona sin internet) y, en Android, además con el lector del
 *   sistema. Si uno no ve el QR, lo ve el otro. Si ZXing no puede arrancar, queda jsQR.
 * - Se recupera sola: si el celular se bloqueó, entró una llamada o la cámara se congeló, la reabre.
 */

type DetectedBarcode = { rawValue: string; boundingBox?: DOMRectReadOnly }
/** Un QR a la vista. `off`: qué tan lejos del centro está (0 en el medio, 1 en el borde). */
export type Sighting = { text: string; off: number }
type BarcodeDetectorCtor = {
  new (options: { formats: string[] }): { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
  getSupportedFormats?: () => Promise<string[]>
}
type Decode = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<Sighting[]>
/** Lo que TypeScript todavía no conoce de las cámaras de los celulares. */
type TorchCaps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] }

export const READER_WASM = '/lector/zxing_reader-3.1.9.wasm'
const SIDE = 800 // lado del cuadro que se analiza (el centro de la imagen)
const PAUSE_MS = 45 // respiro entre lecturas: unas 15 por segundo sin calentar el celular
const FROZEN_MS = 2500

const offCenter = (canvas: HTMLCanvasElement, x: number, y: number) => Math.hypot(x - canvas.width / 2, y - canvas.height / 2) / (canvas.width / 2)

let zxing: Promise<Decode> | null = null

/** Prepara el lector. Se llama al abrir la puerta, así la primera lectura no espera. */
export function warmUpReader(): Promise<Decode> {
  zxing ??= (async () => {
    try {
      const { prepareZXingModule, readBarcodes } = await import('zxing-wasm/reader')
      await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? READER_WASM : prefix + path) }, fireImmediately: true })
      const decode: Decode = async (canvas, ctx) => {
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const found = await readBarcodes(image, { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 4 })
        return found
          .filter((f) => f.isValid && f.text)
          .map(({ text, position: p }) => ({
            text,
            off: offCenter(canvas, (p.topLeft.x + p.topRight.x + p.bottomLeft.x + p.bottomRight.x) / 4, (p.topLeft.y + p.topRight.y + p.bottomLeft.y + p.bottomRight.y) / 4),
          }))
      }
      return decode
    } catch {
      const jsQR = (await import('jsqr')).default
      const decode: Decode = async (canvas, ctx) => {
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })
        return found?.data ? [{ text: found.data, off: 0 }] : []
      }
      return decode
    }
  })().catch((e) => {
    zxing = null // que se pueda volver a intentar
    throw e
  })
  return zxing
}

async function nativeReader(): Promise<Decode | null> {
  const Native = (window as Window & { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  if (!Native) return null
  try {
    if (!(await Native.getSupportedFormats?.())?.includes('qr_code')) return null
    const detector = new Native({ formats: ['qr_code'] })
    return async (canvas) =>
      (await detector.detect(canvas))
        .filter((d) => d.rawValue)
        .map(({ rawValue, boundingBox: b }) => ({ text: rawValue, off: b ? offCenter(canvas, b.x + b.width / 2, b.y + b.height / 2) : 0 }))
  } catch {
    return null
  }
}

export type ScannerEvents = {
  /** Los QR que se ven en este cuadro, el más centrado primero. Mientras no termina, no se analiza el siguiente. */
  onCodes(codes: Sighting[]): Promise<void> | void
  /** Mientras devuelve false no se analiza la imagen (hay un cartel que atender). */
  active(): boolean
  onState(state: { torch: boolean | null; recovering: boolean }): void
  onLost(err: unknown): void
}

export class Scanner {
  private video: HTMLVideoElement
  private on: ScannerEvents
  private stream: MediaStream | null = null
  private session = 0
  private torch: boolean | null = null
  private restarting = false
  private watch: ReturnType<typeof setInterval> | undefined

  constructor(video: HTMLVideoElement, on: ScannerEvents) {
    this.video = video
    this.on = on
  }

  async start() {
    const session = ++this.session
    await this.openCamera(session)
    if (session !== this.session) return
    const [own, native] = await Promise.all([warmUpReader(), nativeReader()])
    if (session !== this.session) return
    void this.loop(session, own, native)
    this.watchOver(session)
    document.addEventListener('visibilitychange', this.onVisible)
    window.addEventListener('pageshow', this.onVisible)
  }

  stop() {
    this.session++
    clearInterval(this.watch)
    document.removeEventListener('visibilitychange', this.onVisible)
    window.removeEventListener('pageshow', this.onVisible)
    this.closeCamera()
  }

  /** Prende o apaga la linterna (solo si el celular deja). */
  async toggleTorch() {
    if (this.torch === null) return
    await this.setTorch(!this.torch)
  }

  private async setTorch(v: boolean) {
    const track = this.stream?.getVideoTracks()[0]
    try {
      await track?.applyConstraints({ advanced: [{ torch: v } as MediaTrackConstraintSet] })
      this.torch = v
    } catch {
      this.torch = null
    }
    this.on.onState({ torch: this.torch, recovering: false })
  }

  private async openCamera(session: number) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    })
    if (session !== this.session) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.closeCamera()
    this.stream = stream
    const track = stream.getVideoTracks()[0]
    const caps = (track.getCapabilities?.() ?? {}) as TorchCaps
    // Aparte del pedido de resolución: Chrome no deja mezclar los dos.
    if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
    const wasOn = this.torch === true
    this.torch = caps.torch ? false : null
    track.addEventListener('ended', () => void this.restart(session))
    track.addEventListener('mute', () => setTimeout(() => track.muted && void this.restart(session), 1500))
    this.video.srcObject = stream
    await this.video.play()
    if (wasOn && this.torch !== null) await this.setTorch(true)
    else this.on.onState({ torch: this.torch, recovering: false })
  }

  private closeCamera() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.video.srcObject = null
  }

  private async restart(session: number) {
    if (session !== this.session || this.restarting || document.visibilityState !== 'visible') return
    this.restarting = true
    this.on.onState({ torch: this.torch, recovering: true })
    try {
      await this.openCamera(session)
    } catch (err) {
      if (session === this.session) this.on.onLost(err)
    } finally {
      this.restarting = false
    }
  }

  private onVisible = () => {
    if (document.visibilityState !== 'visible' || !this.stream) return
    const track = this.stream.getVideoTracks()[0]
    if (!track || track.readyState === 'ended' || track.muted) void this.restart(this.session)
    else if (this.video.paused) void this.video.play().catch(() => this.restart(this.session))
  }

  /** Si la imagen deja de avanzar, la cámara se congeló aunque el celular diga que anda. */
  private watchOver(session: number) {
    clearInterval(this.watch)
    let last = -1
    let since = Date.now()
    this.watch = setInterval(() => {
      if (session !== this.session) return
      if (document.visibilityState !== 'visible' || this.restarting) {
        since = Date.now()
        return
      }
      if (this.video.currentTime !== last) {
        last = this.video.currentTime
        since = Date.now()
      } else if (Date.now() - since > FROZEN_MS) {
        since = Date.now()
        void this.restart(session)
      }
    }, 1000)
  }

  private async loop(session: number, own: Decode, native: Decode | null) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
    if (!ctx) return
    let turn = 0
    while (session === this.session) {
      const v = this.video
      if (this.on.active() && v.readyState >= 2 && v.videoWidth && document.visibilityState === 'visible') {
        try {
          // El cuadrado del centro, que es lo que se ve en pantalla.
          const side = Math.min(v.videoWidth, v.videoHeight)
          const out = Math.min(SIDE, side)
          if (canvas.width !== out) canvas.width = canvas.height = out
          ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, out, out)
          // Un lector por cuadro, por turnos: el de Android a veces devuelve vacío sin avisar que no anda.
          const decode = native && turn++ % 2 === 0 ? native : own
          const codes = await decode(canvas, ctx).catch(() => [])
          if (codes.length && session === this.session) await this.on.onCodes(codes.sort((a, b) => a.off - b.off))
        } catch {
          /* cuadro ilegible: se sigue */
        }
      }
      await new Promise((r) => setTimeout(r, PAUSE_MS))
    }
  }
}

export function cameraErrorMessage(err: unknown) {
  const name = err instanceof Error ? err.name : ''
  if (name === 'NotAllowedError') return 'Permiso de cámara denegado. Habilitalo en los permisos del sitio y volvé a intentar.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró una cámara en este dispositivo.'
  if (name === 'NotReadableError') return 'La cámara está ocupada por otra app. Cerrala y probá de nuevo.'
  return 'No se pudo abrir la cámara. Tocá de nuevo.'
}
