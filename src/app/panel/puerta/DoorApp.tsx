'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { logout } from '@/app/auth/actions'
import { Logo } from '@/components/Logo'
import { formatShortDay, formatShortNight, formatTime } from '@/lib/format'
import { nfcErrorMessage, nfcSupported, startNfcScan } from '@/lib/nfc'
import { formatPoints, TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import { createClient } from '@/lib/supabase/client'
import { GuestSearch } from './GuestSearch'

type DoorEvent = { id: string; name: string; starts_at: string; ends_at: string | null; venue: string }
type ScanMethod = 'qr' | 'nfc' | 'manual'
/** Lo que devuelven validate_access (ingresos) y deliver_reward (kind 'canje': premios). */
type DoorResult = {
  result: 'permitido' | 'rechazado'
  reason: string | null
  kind: TicketKind | 'tarjeta' | 'canje' | null
  holder: string | null
  sector: string | null
  previous_at: string | null
  other_event: string | null
  count: number
  points: number | null
  rrpp: boolean | null
  /** Solo en un canje: qué premio es y su horario de retiro ("02:00 a 04:00"). */
  prize?: string | null
  window?: string | null
}
type Shown = {
  key: number
  ok: boolean
  /** Ingreso válido de un RRPP: la pantalla se pone azul en vez de verde. */
  rrpp?: boolean
  /** Premio para entregar: la pantalla es arena y no cuenta como ingreso. */
  prize?: string
  title: string
  name: string | null
  detail: string | null
  /** A qué sector va: lo que hay que mirar después de "permitido". */
  sector?: string | null
  points?: number | null
  /** Cuánto queda en pantalla (ms). */
  ms: number
}
type LogEntry = Shown & { at: number; method: ScanMethod }
type LastRead = { value: string; at: number }
/** Desde que se mandó una entrega hasta que falló la conexión (ms). */
type Attempt = { from: number; to: number }

type DetectedBarcode = { rawValue: string }
type BarcodeDetectorCtor = {
  new (options: { formats: string[] }): { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
  getSupportedFormats?: () => Promise<string[]>
}

const RESULT_MS = 2600 // cuánto queda el resultado en pantalla
const PRIZE_MS = 12_000 // un premio: hay que leerlo e ir a buscarlo (o se cierra con un toque)
const CANJE_REJECT_MS = 5000 // un canje que no se entrega: hay que explicarle por qué a la persona
const DEDUPE_MS = 4000 // la misma lectura repetida en este lapso se ignora
const CLOCK_SKEW_MS = 10_000 // diferencia tolerada entre el reloj del celular y el de la base
const HOUR = 60 * 60 * 1000
const EVENT_KEY = 'rioPass.puerta.evento'
const KIND_LABEL: Record<NonNullable<DoorResult['kind']>, string> = { ...TICKET_KIND_LABEL, tarjeta: 'Tarjeta', canje: 'Canje' }

/** El código de un canje, venga del QR (URL completa) o tipeado a mano. */
function redemptionCode(value: string) {
  return value.replace(/^.*\/canje\//, '').replace(/[?#/].*$/, '')
}

// ---------- Textos del resultado ----------
function describe(r: DoorResult, key: number): Shown {
  const kind = r.kind ? KIND_LABEL[r.kind] : null
  const at = r.previous_at ? formatTime(r.previous_at) : null
  if (r.result === 'permitido') {
    const rrpp = !!r.rrpp
    return {
      key,
      ok: true,
      ms: RESULT_MS,
      rrpp,
      title: rrpp ? 'Acceso RRPP' : 'Acceso permitido',
      name: r.holder,
      sector: r.sector,
      detail: kind,
      points: r.points,
    }
  }
  const bad = (title: string, detail: string | null = null, name: string | null = r.holder): Shown => ({ key, ok: false, ms: RESULT_MS, title, name, detail })
  switch (r.reason) {
    case 'ya_usado':
      return bad('Ya usado', at ? `Este QR ya entró a las ${at} h` : 'Este QR ya se usó')
    case 'otro_evento':
      return bad('Otra fecha', r.other_event ? `Es para: ${r.other_event}` : 'Es para otra noche')
    case 'anulado':
      return bad('QR anulado', 'Fue anulado y no permite el ingreso')
    case 'no_registrado':
      return bad('QR no válido', 'No es un QR de Rio', null)
    case 'ya_ingreso':
      return bad('Ya ingresó', at ? `Esta tarjeta entró a las ${at} h` : 'Esta tarjeta ya entró esta noche')
    case 'bloqueada':
      return bad('Tarjeta bloqueada')
    case 'sin_asignar':
      return bad('Tarjeta sin asignar', 'No está asignada a nadie', null)
    case 'no_registrada':
      return bad('Tarjeta no reconocida', 'No está cargada en el sistema', null)
    default:
      return bad('No se pudo leer', 'Probá de nuevo', null)
  }
}

/**
 * Resultado de un QR de canje (deliver_reward). `lost`: las veces que desde este celular se mandó
 * la entrega de este mismo QR y quedó sin respuesta por la conexión. Si la base la registró en
 * alguna de esas, el premio figura entregado pero la persona no lo recibió. En otro momento, lo
 * entregó otro celular.
 */
function describeCanje(r: DoorResult, key: number, lost: Attempt[]): Shown {
  const prize = r.prize ?? 'Premio'
  if (r.result === 'permitido') {
    return { key, ok: true, ms: PRIZE_MS, prize, title: 'Entregá el premio', name: r.holder, detail: 'Dale el ticket o el producto' }
  }
  const bad = (title: string, detail: string, name: string | null = r.holder): Shown => ({ key, ok: false, ms: CANJE_REJECT_MS, title, name, detail })
  switch (r.reason) {
    case 'canje_no_registrado':
      return bad('Canje no válido', 'No es un canje de Rio', null)
    case 'canje_anulado':
      return bad('Canje anulado', `${prize}: se canceló, no lo entregues`)
    case 'canje_ya_entregado': {
      if (!r.previous_at) return bad('Ya entregado', `${prize}: ya se lo dieron`)
      const delivered = new Date(r.previous_at).getTime()
      const time = formatTime(r.previous_at)
      if (lost.some((a) => delivered >= a.from - CLOCK_SKEW_MS && delivered <= a.to + CLOCK_SKEW_MS)) {
        return bad('Ya entregado', `${prize}: se registró recién (${time} h), cuando falló la conexión. Si no se lo diste, dáselo`)
      }
      // Un canje puede ser de otra noche: la hora sola confundiría.
      const otherNight = Date.now() - delivered > 12 * HOUR
      return bad('Ya entregado', `${prize}: se entregó ${otherNight ? `el ${formatShortDay(r.previous_at).toLowerCase()} ` : ''}a las ${time} h`)
    }
    case 'canje_no_se_retira':
      return bad('No se retira acá', `${prize}: se usa en la web, desde su cuenta`)
    case 'canje_no_es_esta_noche':
      return bad('No es esta noche', 'La fecha elegida no está en curso: fijate arriba si es la correcta')
    case 'canje_fuera_de_horario':
      return bad('Fuera de horario', r.window ? `${prize}: se retira de ${r.window}` : `${prize}: todavía no se puede retirar`)
    default:
      return bad('No se pudo leer', 'No entregues nada: probá de nuevo', null)
  }
}

/** Color de la pantalla y del registro según el resultado. */
function tone(s: Shown) {
  if (!s.ok) return 'is-bad'
  return s.prize ? 'is-prize' : s.rrpp ? 'is-rrpp' : 'is-ok'
}

/** Segunda línea del registro de lecturas. */
function logDetail(s: Shown) {
  if (s.prize) return `Premio entregado · ${s.prize}`
  if (s.ok) return [s.sector, s.detail].filter(Boolean).join(' · ') || 'Permitido'
  return s.name ? s.title : (s.detail ?? s.title)
}

function cameraErrorMessage(err: unknown) {
  const name = err instanceof Error ? err.name : ''
  if (name === 'NotAllowedError') return 'Permiso de cámara denegado. Habilitalo en los permisos del sitio y volvé a intentar.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró una cámara en este dispositivo.'
  if (name === 'NotReadableError') return 'La cámara está ocupada por otra app. Cerrala y probá de nuevo.'
  return 'No se pudo abrir la cámara.'
}

const noopSubscribe = () => () => {}

// Reloj de minutos (para avisar si la fecha elegida no es la de hoy) sin Date.now() en el render.
const subscribeMinute = (cb: () => void) => {
  const id = window.setInterval(cb, 30_000)
  return () => window.clearInterval(id)
}
const getMinute = () => Math.floor(Date.now() / 60_000)
const getServerMinute = () => 0

/** La fecha "es esta noche" desde 6 h antes de abrir hasta 2 h después del cierre (o 12 h si no tiene cierre). */
function isTonight(event: DoorEvent, now: number) {
  const start = new Date(event.starts_at).getTime()
  const end = event.ends_at ? new Date(event.ends_at).getTime() : start + 12 * HOUR
  return now >= start - 6 * HOUR && now <= end + 2 * HOUR
}
function readSavedEvent() {
  try {
    return localStorage.getItem(EVENT_KEY)
  } catch {
    return null // sin almacenamiento: se usa la primera fecha
  }
}

export function DoorApp({ events, staffName, isOrganizer }: { events: DoorEvent[]; staffName: string; isOrganizer: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const canNfc = useSyncExternalStore(noopSubscribe, nfcSupported, () => false)

  // Fecha: la elegida ahora, si no la última elegida en este celular, si no la más próxima.
  const saved = useSyncExternalStore(noopSubscribe, readSavedEvent, () => null)
  const [chosen, setChosen] = useState<string | null>(null)
  const eventId = chosen ?? (saved && events.some((e) => e.id === saved) ? saved : (events[0]?.id ?? ''))
  const [count, setCount] = useState<number | null>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [nfcOn, setNfcOn] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [repeated, setRepeated] = useState<ScanMethod | null>(null) // se volvió a leer lo mismo: no se valida
  const [shown, setShown] = useState<Shown | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const loopRef = useRef<number | undefined>(undefined)
  const nfcAbortRef = useRef<AbortController | null>(null)
  const pausedRef = useRef(false)
  const lastRef = useRef<LastRead | null>(null)
  const lostDeliveriesRef = useRef(new Map<string, Attempt[]>()) // entregas sin respuesta, por código del canje
  const hideTimerRef = useRef<number | undefined>(undefined)
  const repeatedTimerRef = useRef<number | undefined>(undefined)
  const keyRef = useRef(0)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const audioRef = useRef<AudioContext | null>(null)

  const event = events.find((e) => e.id === eventId) ?? null
  const minute = useSyncExternalStore(subscribeMinute, getMinute, getServerMinute)
  const wrongNight = !!event && minute > 0 && !isTonight(event, minute * 60_000)

  // Contador de ingresos de la fecha elegida.
  useEffect(() => {
    if (!eventId) return
    let cancelled = false
    supabase.rpc('door_stats', { _event_id: eventId }).then(({ data }) => {
      if (!cancelled && data && typeof data === 'object' && 'permitidos' in data) setCount(Number(data.permitidos))
    })
    return () => {
      cancelled = true
    }
  }, [eventId, supabase])

  // ---------- Feedback: vibración, sonido, pantalla encendida ----------
  const unlockAudio = useCallback(() => {
    try {
      audioRef.current = audioRef.current ?? new AudioContext()
      if (audioRef.current.state === 'suspended') void audioRef.current.resume()
    } catch {
      /* sin sonido */
    }
  }, [])

  const feedback = useCallback((ok: boolean, prize: boolean) => {
    try {
      navigator.vibrate?.(prize ? [120, 70, 120, 70, 120] : ok ? 150 : [250, 100, 250])
    } catch {
      /* opcional */
    }
    const ctx = audioRef.current
    if (!ctx) return
    try {
      const t0 = ctx.currentTime
      const tones: [number, number, number][] = prize
        ? [[784, 0, 0.11], [988, 0.12, 0.11], [1319, 0.24, 0.11], [1568, 0.36, 0.28]]
        : ok
          ? [[988, 0, 0.11], [1319, 0.12, 0.22]]
          : [[196, 0, 0.2], [196, 0.26, 0.34]]
      for (const [freq, start, dur] of tones) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = ok ? 'sine' : 'square'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.0001, t0 + start)
        gain.gain.exponentialRampToValueAtTime(ok ? 0.35 : 0.16, t0 + start + 0.015)
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur)
        osc.connect(gain).connect(ctx.destination)
        osc.start(t0 + start)
        osc.stop(t0 + start + dur + 0.02)
      }
    } catch {
      /* sin sonido */
    }
  }, [])

  const keepAwake = useCallback(async (on: boolean) => {
    try {
      if (on && !wakeLockRef.current && 'wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen')
        wakeLockRef.current.addEventListener('release', () => {
          wakeLockRef.current = null
        })
      } else if (!on && wakeLockRef.current) {
        await wakeLockRef.current.release()
        wakeLockRef.current = null
      }
    } catch {
      /* si falla, la pantalla se apaga sola como siempre */
    }
  }, [])

  // ---------- Resultado ----------
  const hide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current)
    setShown(null)
    // El mismo QR se ignora desde que se cierra el resultado, no desde que se leyó: con la red lenta o
    // en un canje, si sigue frente a la cámara saltaría "Ya usado" encima de lo que se acaba de validar.
    if (lastRef.current) lastRef.current.at = Date.now()
    pausedRef.current = false
  }, [])

  const show = useCallback(
    (s: Shown, method: ScanMethod) => {
      setShown(s)
      setLog((prev) => [{ ...s, at: Date.now(), method }, ...prev].slice(0, 15))
      feedback(s.ok, !!s.prize)
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = window.setTimeout(hide, s.ms)
    },
    [feedback, hide],
  )

  // ---------- Validación (la decide la base de datos, de forma atómica) ----------
  const validate = useCallback(
    async (method: ScanMethod, raw: string) => {
      const value = raw.trim()
      if (!eventId || !value || pausedRef.current) return
      const now = Date.now()
      const last = lastRef.current
      if (method !== 'manual' && last?.value === value && now - last.at < DEDUPE_MS) {
        // Se avisa por qué no responde. Un QR no se vuelve a leer hasta que lo saquen de la cámara;
        // una tarjeta se apoya a propósito, así que alcanza con que pase el plazo.
        if (method === 'qr') last.at = now
        setRepeated(method)
        window.clearTimeout(repeatedTimerRef.current)
        repeatedTimerRef.current = window.setTimeout(() => setRepeated(null), method === 'qr' ? 900 : 2500)
        return
      }
      lastRef.current = { value, at: now }
      pausedRef.current = true
      setRepeated(null)
      setBusy(true)

      // Un QR de canje (/canje/<código>) es un premio para entregar, no un ingreso. Si tipearon
      // el código suelto, la base avisa que es un canje y se entrega con el mismo valor.
      const deliver = () => supabase.rpc('deliver_reward', { _event_id: eventId, _value: value })
      let canje = method !== 'nfc' && value.includes('/canje/')
      let { data, error } = canje
        ? await deliver()
        : await supabase.rpc('validate_access', { _event_id: eventId, _method: method, _value: value })
      if (!canje && !error && (data as DoorResult | null)?.reason === 'es_canje') {
        canje = true
        ;({ data, error } = await deliver())
      }
      setBusy(false)
      keyRef.current += 1

      if (error || !data) {
        lastRef.current = null // que se pueda reintentar
        // Pudo haberse registrado igual: se recuerda para explicarlo si al reintentar ya figura entregado.
        if (canje) {
          const code = redemptionCode(value)
          const lost = lostDeliveriesRef.current.get(code) ?? []
          lostDeliveriesRef.current.set(code, [...lost, { from: now, to: Date.now() }])
        }
        const offline = typeof navigator !== 'undefined' && !navigator.onLine
        const retry = offline ? 'Revisá el wifi o los datos y volvé a escanear' : 'No se pudo validar. Probá de nuevo'
        show(
          {
            key: keyRef.current,
            ok: false,
            ms: canje ? CANJE_REJECT_MS : RESULT_MS,
            title: offline ? 'Sin conexión' : 'Error',
            name: null,
            detail: canje ? 'No entregues el premio todavía: volvé a escanear el QR' : retry,
          },
          method,
        )
        return
      }

      const result = data as unknown as DoorResult
      setCount(result.count) // ingresos de la fecha: un canje no lo cambia
      if (!canje) {
        show(describe(result, keyRef.current), method)
        return
      }
      const code = redemptionCode(value)
      const lost = lostDeliveriesRef.current.get(code) ?? []
      lostDeliveriesRef.current.delete(code)
      show(describeCanje(result, keyRef.current, lost), method)
    },
    [eventId, supabase, show],
  )

  // Los lectores (cámara y NFC) llaman siempre a la última versión de validate.
  const validateRef = useRef(validate)
  useEffect(() => {
    validateRef.current = validate
  }, [validate])

  // ---------- Cámara (QR) ----------
  const stopCamera = useCallback(() => {
    window.clearTimeout(loopRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraOn(false)
  }, [])

  async function startCamera() {
    unlockAudio()
    setNotice(null)
    const video = videoRef.current
    if (!video) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      streamRef.current = stream
      video.srcObject = stream
      await video.play()

      // Lector nativo (Chrome/Android) o, si no hay, jsQR (iPhone y otros).
      let detect: (v: HTMLVideoElement) => Promise<string | null>
      const Native = (window as Window & { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
      const formats = Native ? await Native.getSupportedFormats?.().catch(() => []) : []
      if (Native && formats?.includes('qr_code')) {
        const detector = new Native({ formats: ['qr_code'] })
        detect = async (v) => (await detector.detect(v))[0]?.rawValue ?? null
      } else {
        const jsQR = (await import('jsqr')).default
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        detect = async (v) => {
          if (!ctx || !v.videoWidth) return null
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight))
          canvas.width = Math.round(v.videoWidth * scale)
          canvas.height = Math.round(v.videoHeight * scale)
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null
        }
      }

      setCameraOn(true)
      requestAnimationFrame(() => video.parentElement?.scrollIntoView({ block: 'start' }))
      void keepAwake(true)
      const tick = async () => {
        if (!streamRef.current) return
        if (!pausedRef.current && video.readyState >= 2) {
          try {
            const value = await detect(video)
            if (value) await validateRef.current('qr', value)
          } catch {
            /* frame ilegible: se sigue */
          }
        }
        loopRef.current = window.setTimeout(tick, 160)
      }
      void tick()
    } catch (err) {
      stopCamera()
      setNotice(cameraErrorMessage(err))
    }
  }

  // ---------- NFC (tarjetas) ----------
  async function toggleNfc() {
    if (nfcOn) {
      nfcAbortRef.current?.abort()
      setNfcOn(false)
      return
    }
    unlockAudio()
    setNotice(null)
    const ctrl = new AbortController()
    nfcAbortRef.current = ctrl
    try {
      await startNfcScan(
        (uid) => void validateRef.current('nfc', uid),
        () => setNotice('No se pudo leer la tarjeta. Apoyala de nuevo y dejala quieta un segundo.'),
        ctrl.signal,
      )
      setNfcOn(true)
      void keepAwake(true)
    } catch (err) {
      if (!ctrl.signal.aborted) setNotice(nfcErrorMessage(err))
    }
  }

  // Apagar todo al salir de la pantalla. Next la deja oculta con su estado: si no se limpia, al
  // volver el botón diría que sigue leyendo tarjetas con el lector apagado.
  useEffect(() => {
    return () => {
      stopCamera()
      nfcAbortRef.current?.abort()
      setNfcOn(false)
      void keepAwake(false)
      hide()
      window.clearTimeout(repeatedTimerRef.current)
      setRepeated(null)
    }
  }, [stopCamera, keepAwake, hide])

  function onEventChange(id: string) {
    setChosen(id)
    setCount(null)
    setLog([])
    lastRef.current = null
    lostDeliveriesRef.current.clear()
    try {
      localStorage.setItem(EVENT_KEY, id)
    } catch {
      /* opcional */
    }
  }

  function onManual(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    unlockAudio()
    const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement
    const value = input.value
    input.value = ''
    input.blur()
    void validate('manual', value)
  }

  if (events.length === 0) {
    return (
      <main className="door-app">
        <DoorTop staffName={staffName} isOrganizer={isOrganizer} />
        <div className="empty">
          <p className="empty-title">No hay fechas publicadas</p>
          <p>Cuando se publique la próxima, la vas a poder elegir acá.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="door-app">
      <DoorTop staffName={staffName} isOrganizer={isOrganizer} />

      <label className="door-event">
        <span className="label">Fecha</span>
        <select className="input" value={eventId} onChange={(e) => onEventChange(e.target.value)}>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {formatShortNight(e.starts_at)} · {e.name}
            </option>
          ))}
        </select>
      </label>

      {wrongNight && event && (
        <p className="door-warning" role="alert">
          Ojo: esta fecha no es la de hoy.
        </p>
      )}

      <div className="door-count" aria-live="polite">
        <span className="door-count-value">{count ?? '–'}</span>
        <span className="door-count-label">ingresos</span>
      </div>

      <div className={`door-camera${cameraOn ? ' is-on' : ''}`}>
        <video ref={videoRef} playsInline muted aria-label="Cámara para escanear QR" />
        <span className="door-camera-frame" aria-hidden="true" />
        {(busy || repeated === 'qr') && <span className="door-busy">{busy ? 'Validando…' : 'Ese QR ya se leyó'}</span>}
      </div>

      <div className="door-actions">
        <button type="button" className={`btn btn-xl${cameraOn ? ' is-stop' : ''}`} onClick={() => (cameraOn ? stopCamera() : startCamera())}>
          {cameraOn ? 'Cerrar cámara' : 'Escanear QR'}
        </button>
        {canNfc && (
          <button type="button" className={`btn btn-secondary btn-tall${nfcOn ? ' is-listening' : ''}`} onClick={toggleNfc}>
            {nfcOn ? 'Leyendo tarjetas · tocar para frenar' : 'Leer tarjetas NFC'}
          </button>
        )}
      </div>
      {nfcOn && (
        <p className="door-hint" role="status">
          {repeated === 'nfc' ? 'Esa tarjeta se leyó recién. Esperá unos segundos y apoyala de nuevo.' : 'Apoyá la tarjeta en el dorso del celular. Queda escuchando: una tras otra.'}
        </p>
      )}
      {notice && <p className="door-notice" role="status">{notice}</p>}

      <GuestSearch key={eventId} eventId={eventId} onAdmit={(code) => validate('manual', code)} />

      <section aria-labelledby="door-log-title">
        <h2 id="door-log-title" className="block-title">Últimas lecturas</h2>
        {log.length === 0 ? (
          <p className="muted small">Todavía no se validó nada desde este celular.</p>
        ) : (
          <ul className="list">
            {log.map((entry) => (
              <li key={entry.key} className={`door-log ${tone(entry)}`}>
                <span className="door-log-mark" aria-hidden="true">{entry.ok ? '✓' : '✕'}</span>
                <div className="door-log-body">
                  <p className="door-log-main">{entry.name ?? entry.title}</p>
                  <p className="muted small">{logDetail(entry)}</p>
                </div>
                <span className="door-log-time">{formatTime(new Date(entry.at).toISOString())}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="card door-manual">
        <summary>Ingresar código a mano</summary>
        <form onSubmit={onManual} className="door-manual-form">
          <input name="code" className="input mono" placeholder="Código del QR o número de tarjeta" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <button type="submit" className="btn btn-primary">Validar</button>
        </form>
      </details>

      {shown && <ResultScreen shown={shown} onClose={hide} />}
    </main>
  )
}

/** Resultado a pantalla completa. Se cierra solo o con un toque. */
function ResultScreen({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  return (
    <div className={`door-result ${tone(shown)}`} role="alert" onClick={onClose}>
      <Logo className="door-result-logo" />
      <div className="door-result-inner" key={shown.key}>
        <div className="door-result-icon" aria-hidden="true">
          {shown.prize ? (
            <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 23v16h30V23M6 15h36v8H6zM24 15v24M24 15c-3-8-13-8-11-2 .6 1.8 5 2 11 2zM24 15c3-8 13-8 11-2-.6 1.8-5 2-11 2z" /></svg>
          ) : shown.ok ? (
            <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M11 25l8.5 8.5L37 15" /></svg>
          ) : (
            <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"><path d="M15 15l18 18M33 15L15 33" /></svg>
          )}
        </div>
        <p className="door-result-title">{shown.title}</p>
        {shown.prize && <p className="door-result-prize">{shown.prize}</p>}
        {shown.name && (
          <p className="door-result-name">
            {shown.prize && <span className="door-result-for">A nombre de </span>}
            {shown.name}
          </p>
        )}
        {shown.sector && <p className="door-result-sector">{shown.sector}</p>}
        {shown.detail && <p className="door-result-detail">{shown.detail}</p>}
        {shown.points ? <p className="door-result-points">+{formatPoints(shown.points)}</p> : null}
      </div>
      <div className="door-result-progress">
        <span key={shown.key} style={{ animationDuration: `${shown.ms}ms` }} />
      </div>
      <p className="door-result-hint">{shown.prize ? 'Tocá cuando se lo diste' : 'Tocá para seguir'}</p>
    </div>
  )
}

function DoorTop({ staffName, isOrganizer }: { staffName: string; isOrganizer: boolean }) {
  return (
    <header className="door-top">
      <div className="brand">
        <Logo className="brand-logo" />
        <span className="brand-sep" aria-hidden="true" />
        <h1 className="brand-pass">PUERTA</h1>
        {staffName && <span className="door-staff">{staffName}</span>}
      </div>
      {isOrganizer ? (
        <Link href="/panel/eventos" className="nav-link">
          Panel
        </Link>
      ) : (
        <form action={logout}>
          <input type="hidden" name="from" value="panel" />
          <button
            type="submit"
            className="nav-link door-logout"
            onClick={(e) => {
              if (!confirm('¿Salir de la puerta en este celular? Para volver hay que ingresar de nuevo.')) e.preventDefault()
            }}
          >
            Salir
          </button>
        </form>
      )}
    </header>
  )
}
