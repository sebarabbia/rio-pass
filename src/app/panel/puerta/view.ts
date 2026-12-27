import type { Sighting } from './scanner'

/**
 * Los QR ya atendidos que pueden seguir delante de la cámara: cuál sigue ahí, cuál se fue y volvió.
 *
 * El reloj es el de la cámara: avanza solo mientras mira. Con un cartel que la frena no se sabe si el
 * QR se fue, y ese rato no cuenta. Pero si estuvo cerrada o tapada, lo que haya delante es de nuevo.
 *
 * Los imports son solo de tipos: así se puede probar con Node, sin navegador.
 */

export const GONE_MS = 1200 // sin verlo por este tiempo se fue: si vuelve, se valida de nuevo
/**
 * Sin verlo menos que eso, puede ser otra persona con la misma captura o la misma que movió el celular:
 * mientras se mueve, se desenfoca o le da un reflejo, el QR no se lee (en las pruebas, cortes de hasta
 * 750 ms, tan largos como un relevo apurado: solo con el tiempo no se distinguen). Los distingue la luz:
 * una pantalla movida sigue iluminando el cuadro; una que se fue apaga al menos lo que ponía el QR. Si
 * se la vio irse alcanza con BACK_MS. Si no se puede saber (mucha luz alrededor), recién a los
 * BACK_UNSURE_MS.
 */
const BACK_MS = 280
const BACK_UNSURE_MS = 800
const BACK_READS = 3 // cuadros seguidos sin el celular: en uno lento, uno solo perdido ya son 200 ms
const MIN_GLOW = 2 // menos luz que esto no se distingue de un cambio cualquiera
const RISE = 2 // un reflejo que sube la luz de golpe no cuenta como luz del celular
const CENTERED = 0.5 // "volvió" es para el QR al que apuntan, no para uno que entra y sale por el borde
const CLEARLY_CLOSER = 0.6 // con dos QR a la vista, el nuevo tiene que estar bastante más centrado que el ya leído

/** `at`: cuándo se lo vio por última vez, y con qué luz. `missed`: cuadros seguidos sin leerlo; `left`: en cuántos el celular ni estaba. */
type Entry<T> = { at: number; light: number; glow: number; missed: number; left: number; back: boolean; data: T | null }
/** `text`: el QR al que apuntan. Si `how` no es 'nuevo', uno ya atendido. */
export type Look = { how: 'nuevo' | 'volvio' | 'sigue'; text: string }

export class InView<T> {
  private now = 0
  private looked = 0
  private seen = new Map<string, Entry<T>>()
  private frame: { codes: Sighting[]; light: number } = { codes: [], light: 0 }

  /** Un cuadro de la cámara, con los QR del más centrado al menos. `watched`: ver ScannerEvents. */
  look(found: Sighting[], watched: number, light: number): Look | null {
    this.now += watched
    if (!watched && Date.now() - this.looked >= GONE_MS) this.seen.clear()
    this.looked = Date.now()
    const codes = found.map((c) => ({ ...c, text: c.text.trim() }))
    for (const [text, e] of this.seen) {
      if (codes.some((c) => c.text === text)) continue
      e.missed += 1
      if (e.glow >= MIN_GLOW && light < e.light - e.glow) e.left += 1
    }
    this.frame = { codes, light }
    if (!codes.length) return null

    const [aim] = codes
    const old = codes.filter((c) => this.here(c.text))
    for (const c of old) {
      const e = this.seen.get(c.text)!
      const away = this.now - e.at
      if ((away >= BACK_MS && e.left >= BACK_READS) || (away >= BACK_UNSURE_MS && e.missed >= BACK_READS)) e.back = true
      Object.assign(e, { at: this.now, light: Math.min(light, e.light + RISE), glow: c.glow, missed: 0, left: 0 })
    }
    if (!old.some((c) => c.text === aim.text || aim.off > c.off * CLEARLY_CLOSER)) return { how: 'nuevo', text: aim.text }
    if (this.seen.get(aim.text)?.back && aim.off <= CENTERED) return { how: 'volvio', text: aim.text }
    return { how: 'sigue', text: old[0].text }
  }

  private here(text: string) {
    const e = this.seen.get(text)
    return !!e && this.now - e.at < GONE_MS
  }

  /** Un cartel que frenaba la cámara se cerró: ese rato no cuenta. */
  resume() {
    this.looked = Date.now()
  }

  /** Lo que se está atendiendo, o lo que dio. */
  set(text: string, data: T | null) {
    for (const old of this.seen.keys()) if (!this.here(old)) this.seen.delete(old)
    const glow = this.frame.codes.find((c) => c.text === text)?.glow ?? 0
    this.seen.set(text, { at: this.now, light: this.frame.light, glow, missed: 0, left: 0, back: false, data })
  }

  get(text: string): T | null {
    return this.seen.get(text)?.data ?? null
  }

  /** Que se lo pueda leer de nuevo enseguida. */
  forget(which: (text: string, data: T | null) => boolean) {
    for (const [text, e] of this.seen) if (which(text, e.data)) this.seen.delete(text)
  }

  clear() {
    this.seen.clear()
  }
}
