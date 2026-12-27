import jsQR from 'jsqr'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'

/**
 * Cámara y lector de QR de la puerta.
 *
 * - Pide buena resolución: por defecto los celulares dan 640x480 y un QR a 40 cm no se llega a leer.
 * - Lee con ZXing (viene con la app, funciona sin internet) y, en Android, además con el lector del
 *   sistema. Si uno no ve el QR, lo ve el otro. Si ZXing no puede arrancar, queda jsQR.
 * - Empieza a leer con el primer lector que esté listo: no espera a que se bajen los demás.
 * - Se recupera sola: si el celular se bloqueó, entró una llamada o la cámara se congeló, la reabre.
 *
 * Los lectores se importan de entrada (no cuando hacen falta) para que queden guardados junto con
 * la página y funcionen sin internet.
 */

type DetectedBarcode = { rawValue: string; boundingBox?: DOMRectReadOnly }
/** Un QR en el cuadro: su centro y su lado. */
type Found = { text: string; x: number; y: number; side: number }
/**
 * Un QR a la vista. `off`: qué tan lejos del centro está (0 en el medio, 1 en el borde). `glow`: cuánta
 * de la luz del cuadro pone él (0 a 255, como `light`): lo que se apaga cuando ese celular se va.
 */
export type Sighting = { text: string; off: number; glow: number }
type BarcodeDetectorCtor = {
  new (options: { formats: string[] }): { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
  getSupportedFormats?: () => Promise<string[]>
}
type Decode = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => Promise<Found[]>
/** Lo que TypeScript todavía no conoce de las cámaras de los celulares. */
type TorchCaps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] }

export const READER_WASM = '/lector/zxing_reader-3.1.9.wasm'
const SIDE = 800 // lado del cuadro que se analiza (el centro de la imagen)
const PAUSE_MS = 45 // respiro entre lecturas: unas 15 por segundo sin calentar el celular
const FROZEN_MS = 2500
const READER_WAIT_MS = 6000 // si ZXing no terminó de bajar en este tiempo, mientras tanto lee jsQR
const HUNG_MS = 1500 // un lector que no contesta en este tiempo se deja de usar
const REOPEN_MS = [0, 400, 1200] // reintentos al reabrir la cámara
const STEP_MS = 400 // lo máximo que cuenta un cuadro como tiempo mirando: si tardó más, el lector estaba trabado

const GRID = 32 // para medir la luz alcanza con una miniatura

/** El centro y el lado de un QR a partir de sus esquinas. */
function boxOf(text: string, corners: { x: number; y: number }[]): Found {
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  return { text, x: mean(xs), y: mean(ys), side: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) }
}

/** Mide la luz del cuadro: un celular que se movió la deja casi igual aunque no se lea; uno que se fue, no. */
class LightMeter {
  private ctx: CanvasRenderingContext2D | null
  private cells = new Uint8ClampedArray()
  /** La del último cuadro (0 a 255). */
  light = 0

  constructor() {
    const c = document.createElement('canvas')
    c.width = c.height = GRID
    this.ctx = c.getContext('2d', { willReadFrequently: true, alpha: false })
    if (this.ctx) this.ctx.imageSmoothingQuality = 'medium'
  }

  take(frame: HTMLCanvasElement) {
    if (!this.ctx) return
    this.ctx.drawImage(frame, 0, 0, GRID, GRID)
    this.cells = this.ctx.getImageData(0, 0, GRID, GRID).data
    this.light = this.sum(() => true).total / (GRID * GRID)
  }

  private sum(inside: (x: number, y: number) => boolean) {
    let total = 0
    let n = 0
    for (let i = 0; i < this.cells.length; i += 4) {
      const cell = i / 4
      if (!inside(cell % GRID, Math.floor(cell / GRID))) continue
      total += (this.cells[i] * 3 + this.cells[i + 1] * 6 + this.cells[i + 2]) / 10
      n++
    }
    return { total, n }
  }

  /** Cuánto más oscuro quedaría el cuadro si en lugar del QR estuviera lo que hay alrededor. */
  glow(f: Found, side: number) {
    const k = GRID / side
    const inQr = (x: number, y: number) => Math.abs(x + 0.5 - f.x * k) <= (f.side * k) / 2 && Math.abs(y + 0.5 - f.y * k) <= (f.side * k) / 2
    const qr = this.sum(inQr)
    const rest = this.sum((x, y) => !inQr(x, y))
    return qr.n && rest.n ? Math.max(0, qr.total - (rest.total / rest.n) * qr.n) / (GRID * GRID) : 0
  }
}

let zxing: Promise<Decode> | null = null

/** Prepara el lector principal. Se llama al abrir la puerta, así la primera lectura no espera. */
export function warmUpReader(): Promise<Decode> {
  zxing ??= (async () => {
    await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? READER_WASM : prefix + path) }, fireImmediately: true })
    const decode: Decode = async (canvas, ctx) => {
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const found = await readBarcodes(image, { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 4 })
      return found
        .filter((f) => f.isValid && f.text)
        .map(({ text, position: p }) => boxOf(text, [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft]))
    }
    return decode
  })().catch((e) => {
    zxing = null // que se pueda volver a intentar
    throw e
  })
  return zxing
}

/** El de repuesto: más lento, pero no necesita bajar nada. */
const spareReader: Decode = async (canvas, ctx) => {
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })
  if (!found?.data) return []
  const l = found.location
  return [boxOf(found.data, [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner])]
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
        .map(({ rawValue, boundingBox: b }) => (b ? { text: rawValue, x: b.x + b.width / 2, y: b.y + b.height / 2, side: Math.max(b.width, b.height) } : { text: rawValue, x: canvas.width / 2, y: canvas.height / 2, side: 0 }))
  } catch {
    return null
  }
}

export type ScannerEvents = {
  /**
   * Los QR que se ven en este cuadro, el más centrado primero (o ninguno). Mientras no termina, no se
   * analiza el siguiente. `watched`: cuánto pasó desde el cuadro anterior con la cámara mirando (0 si
   * venía en pausa; lo que se tarda en validar tampoco cuenta): así se sabe cuánto hace que un QR no
   * está, y no cuánto hace que no se mira. `light`: la luz de este cuadro (0 a 255).
   */
  onCodes(codes: Sighting[], watched: number, light: number): Promise<void> | void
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
  /** Los lectores listos. Se suman a medida que terminan de prepararse. */
  private readers: { own: Decode | null; native: Decode | null } = { own: null, native: null }

  constructor(video: HTMLVideoElement, on: ScannerEvents) {
    this.video = video
    this.on = on
  }

  async start() {
    const session = ++this.session
    await this.openCamera(session)
    if (session !== this.session) return
    const own = warmUpReader().then((d) => void (this.readers.own = d)).catch(() => {})
    const native = nativeReader().then((d) => void (this.readers.native = d))
    // Alcanza con uno. Si ninguno está listo a tiempo (el archivo no termina de bajar), arranca el de repuesto.
    await Promise.race([own, native.then(() => (this.readers.native ? undefined : own)), new Promise((ok) => setTimeout(ok, READER_WAIT_MS))])
    if (session !== this.session) return
    void this.loop(session)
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
    // Primero se suelta la anterior: si no, el navegador devuelve la misma imagen congelada.
    this.closeCamera()
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    })
    if (session !== this.session) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.stream = stream
    const track = stream.getVideoTracks()[0]
    const caps = (track.getCapabilities?.() ?? {}) as TorchCaps
    // Aparte del pedido de resolución: Chrome no deja mezclar los dos.
    if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
    const wasOn = this.torch === true
    this.torch = caps.torch ? false : null
    // Los avisos de una cámara que ya se reemplazó no cuentan: reabrirían la nueva una y otra vez.
    const current = () => this.stream === stream
    track.addEventListener('ended', () => current() && void this.restart(session))
    track.addEventListener('mute', () => setTimeout(() => current() && track.muted && void this.restart(session), 1500))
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
    let error: unknown = null
    for (const ms of REOPEN_MS) {
      if (ms) await new Promise((ok) => setTimeout(ok, ms))
      if (session !== this.session) break
      try {
        await this.openCamera(session)
        error = null
        break
      } catch (err) {
        error = err
        if (err instanceof Error && err.name === 'NotAllowedError') break // le sacaron el permiso: insistir no sirve
      }
    }
    this.restarting = false
    if (error && session === this.session) this.on.onLost(error)
  }

  private onVisible = () => {
    if (document.visibilityState !== 'visible' || this.restarting) return
    const track = this.stream?.getVideoTracks()[0]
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

  /** El lector del celular se puede quedar colgado sin avisar: la fila no puede esperarlo. */
  private async inTime(found: Promise<Found[]>, onHung: () => void): Promise<Found[]> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<Found[]>((ok) => {
      timer = setTimeout(() => {
        onHung()
        ok([])
      }, HUNG_MS)
    })
    try {
      return await Promise.race([found, late])
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
  }

  private async loop(session: number) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
    if (!ctx) return
    const meter = new LightMeter()
    let turn = 0
    let last = 0 // cuándo se tomó el cuadro anterior; 0: venía en pausa
    while (session === this.session) {
      const v = this.video
      if (this.on.active() && v.readyState >= 2 && v.videoWidth && document.visibilityState === 'visible') {
        const taken = performance.now()
        const watched = last ? Math.min(taken - last, STEP_MS) : 0
        last = taken
        try {
          // El cuadrado del centro, que es lo que se ve en pantalla.
          const side = Math.min(v.videoWidth, v.videoHeight)
          const out = Math.min(SIDE, side)
          if (canvas.width !== out) canvas.width = canvas.height = out
          ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, out, out)
          meter.take(canvas)
          // Un lector por cuadro, por turnos: el de Android a veces devuelve vacío sin avisar que no anda
          // (y si el propio todavía no bajó, el de repuesto).
          const { own, native } = this.readers
          const decode = native && turn++ % 2 === 0 ? native : (own ?? spareReader)
          const found = await this.inTime(decode(canvas, ctx), () => {
            if (decode === native) this.readers.native = null
          })
          if (session === this.session) {
            const read = performance.now()
            const codes = found.map((f) => ({ text: f.text, off: Math.hypot(f.x - out / 2, f.y - out / 2) / (out / 2), glow: meter.glow(f, out) }))
            await this.on.onCodes(codes.sort((a, b) => a.off - b.off), watched, meter.light)
            last += performance.now() - read
          }
        } catch {
          /* cuadro ilegible: se sigue */
        }
      } else last = 0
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
