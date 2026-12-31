'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { LogoutForm } from '@/components/LogoutForm'
import { Logo } from '@/components/Logo'
import { formatMoney, formatShortDay, formatShortNight, formatTime } from '@/lib/format'
import { nfcErrorMessage, nfcSupported, startNfcScan } from '@/lib/nfc'
import { keepTrying } from '@/lib/offline'
import { formatPoints, TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import { DoorEngine, type Checked, type Duplicate, type Late, type ScanMethod, type Snapshot } from './engine'
import { GuestSearch } from './GuestSearch'
import { cameraErrorMessage, READER_WASM, Scanner, warmUpReader, type Sighting } from './scanner'
import { askDoor, doorSession } from './session'
import { deviceId, doorStore, forgetOldLists, sha256 } from './store'
import { GONE_MS, InView } from './view'

type DoorEvent = { id: string; name: string; starts_at: string; ends_at: string | null; venue: string; is_test: boolean }
/** Lo que devuelve deliver_reward (premios). */
type PrizeResult = {
  result: 'permitido' | 'rechazado'
  reason: string | null
  holder: string | null
  previous_at: string | null
  previous_by?: string | null
  /** Qué premio es y su horario de retiro ("02:00 a 04:00"). */
  prize?: string | null
  window?: string | null
}
type Tone = 'ok' | 'late' | 'bad' | 'rrpp' | 'prize' | 'warn' | 'test'
type Icon = 'anulado' | 'fecha' | 'nada'
type Shown = {
  key: number
  tone: Tone
  /** Llegó tarde: lo que hay que cobrarle. Queda en pantalla hasta que se resuelve. */
  fee?: number
  /** Premio para entregar: no cuenta como ingreso. */
  prize?: string
  title: string
  name: string | null
  detail: string | null
  /** A qué sector va: lo que hay que mirar después de "permitido". */
  sector?: string | null
  points?: number | null
  /** Ya se había usado: a qué hora y quién lo validó. `here`: fue en este mismo celular. */
  used?: { when: string | null; by: string | null; here: boolean }
  /** Volvió muy rápido: puede ser otra persona o la misma que movió el celular. No frena la fila. */
  brief?: boolean
  /** El dibujo del rechazo (si no, una cruz). */
  icon?: Icon
  /** Cuánto queda en pantalla (ms). Null: hasta que lo toquen. */
  ms: number | null
  /** Para deshacer un ingreso marcado por error. */
  scan?: { id: string; ticketId: string }
}
type LogEntry = Shown & { at: number; undone?: boolean }
/** Desde que se mandó una entrega hasta que falló la conexión (ms). */
type Attempt = { from: number; to: number }
/** Un QR ya atendido: qué dio. `passed`: si pasó (o se llevó el premio), a qué hora. */
type Attended = { shown: Shown; ticketId?: string | null; passed?: { shown: Shown; at: number } }

const OK_MS = 1700 // un ingreso: se ve y ya se puede leer el siguiente
const NEXT_MS = 550 // desde que se muestra un ingreso hasta que la cámara acepta OTRO QR
const BAD_MS = 4000 // un rechazo: hay que verlo; frena la cámara hasta que pasa o lo tocan
const PRIZE_MS = 12_000 // un premio: hay que leerlo e ir a buscarlo (o se cierra con un toque)
const BACK_SHOW_MS = 2800 // la misma captura enseguida de haber pasado: rojo que se cierra solo
const BACK_HOLD_MS = 1200 // lo que ese rojo se ve sí o sí antes de atender OTRO QR
const AGAIN_MS = 900 // la franja de "ya se leyó" dura esto desde la última vez que se lo vio
const TOUCH_MS = 350 // un toque que venía de antes (la linterna, cerrar) no puede cerrar el aviso recién aparecido
const CARD_DEDUPE_MS = 4000 // una tarjeta apoyada se lee varias veces seguidas
const DELIVER_TIMEOUT_MS = 7000
const UNDO_MS = 10 * 60_000
const CLOCK_SKEW_MS = 10_000 // diferencia tolerada entre el reloj del celular y el de la base
const HOUR = 60 * 60 * 1000
const EVENT_KEY = 'rioPass.puerta.evento'
const RELOADED_KEY = 'rioPass.puerta.recargada'
const RELOAD_AGAIN_MS = 10 * 60_000
const COPY_MS = 60_000 // una página armada hace más que esto al abrirla salió de la copia del celular
const OLD_PAGE_MS = 12 * 60 * 60_000
const BAD_CLOCK_MS = 2 * 60_000 // desde cuánto se avisa que el celular está mal de hora

/** El código de un canje, venga del QR (URL completa) o tipeado a mano. */
function redemptionCode(value: string) {
  return value.replace(/^.*\/canje\//, '').replace(/[?#/].*$/, '')
}

const secondsAgo = (iso: string, offset: number) => Math.round((Date.now() + offset - Date.parse(iso)) / 1000)

/** "a las 01:12 h" (con el día, si no fue esta noche). */
function whenUsed(iso: string, offset = 0) {
  const night = secondsAgo(iso, offset) > 14 * 3600 ? `el ${formatShortDay(iso).toLowerCase()} ` : ''
  return `${night}a las ${formatTime(iso)} h`
}

/** "Recién", "Hace 20 segundos", o null si ya pasó un rato (ahí alcanza con la hora). */
function justNow(iso: string, offset: number) {
  const ago = secondsAgo(iso, offset)
  return ago >= 100 ? null : ago < 5 ? 'Recién' : `Hace ${ago} segundos`
}

// ---------- Textos del resultado ----------
/** `offset`: cuánto le falta al reloj del celular para estar en hora. `here`: el ingreso anterior fue en este celular. */
function describe(r: Checked, key: number, offset: number, here = false): Shown {
  if (r.result === 'permitido') {
    const kind = r.kind === 'tarjeta' ? 'Tarjeta' : r.kind ? TICKET_KIND_LABEL[r.kind as TicketKind] : null
    if (r.test) {
      return { key, tone: 'test', ms: BAD_MS, title: 'QR válido', name: r.holder, sector: r.sector, detail: 'Es una prueba: no se gastó. Sirve igual la noche de la fecha.' }
    }
    if (r.late_fee) {
      return {
        key,
        tone: 'late',
        ms: null,
        fee: r.late_fee,
        title: 'Llegó tarde',
        name: r.holder,
        sector: r.sector,
        detail: null,
        points: r.points,
        scan: r.ticket_id ? { id: r.scanId, ticketId: r.ticket_id } : undefined,
      }
    }
    return {
      key,
      tone: r.rrpp ? 'rrpp' : 'ok',
      ms: OK_MS,
      title: r.rrpp ? 'Acceso RRPP' : 'Acceso permitido',
      name: r.holder,
      sector: r.sector,
      detail: kind,
      points: r.points,
      scan: r.ticket_id ? { id: r.scanId, ticketId: r.ticket_id } : undefined,
    }
  }
  const bad = (title: string, detail: string | null = null, name: string | null = r.holder, more?: Partial<Shown>): Shown => ({ key, tone: 'bad', ms: BAD_MS, title, name, detail, ...more })
  const warn = (title: string, detail: string): Shown => ({ key, tone: 'warn', ms: BAD_MS, title, name: null, detail })
  switch (r.reason) {
    case 'ya_usado':
    case 'ya_ingreso':
      return bad('Ya validado', null, r.holder, {
        ms: null,
        sector: r.sector ?? (r.kind && r.kind !== 'tarjeta' ? TICKET_KIND_LABEL[r.kind as TicketKind] : null),
        used: {
          when: r.previous_at ? `Entró ${whenUsed(r.previous_at, offset)}` : null,
          by: [r.previous_at && justNow(r.previous_at, offset), here ? 'En este celular' : r.previous_by && `Lo validó ${r.previous_by}`].filter(Boolean).join(' · ') || null,
          here,
        },
      })
    case 'transferido':
      return bad('Ya no vale', `Esta entrada se pasó${r.holder ? ` a ${r.holder}` : ' a otra persona'}. El QR nuevo está en su mail`, null)
    case 'otro_evento':
      return bad('Otra fecha', 'No es para esta noche', r.holder, { sector: r.other_event, icon: 'fecha' })
    case 'evento_cancelado':
      return bad('Fecha cancelada', null, r.holder, { icon: 'fecha' })
    case 'anulado':
      return bad('Anulado', 'Este QR ya no permite entrar', r.holder, { sector: r.sector, icon: 'anulado' })
    case 'no_registrado':
      return bad('QR no válido', 'No es una entrada de Rio', null, { icon: 'nada' })
    case 'bloqueada':
      return bad('Tarjeta bloqueada')
    case 'sin_asignar':
      return bad('Tarjeta sin asignar', 'No está asignada a nadie', null)
    case 'no_registrada':
      return bad('Tarjeta no reconocida', 'No está cargada en el sistema', null)
    case 'no_esta_en_la_lista':
      return warn('No está en la lista', 'Sin conexión no se puede revisar más. Apartalo un momento y volvé a leerlo en este celular.')
    case 'tarjeta_sin_conexion':
      return warn('Sin conexión', 'Las tarjetas necesitan internet. Volvé a apoyarla o pedile su QR.')
    case 'sin_conexion':
      return warn('Sin conexión', 'Este celular todavía no bajó la lista. Conectalo al wifi o a los datos.')
    case 'sin_sesion':
      return warn('Sesión vencida', 'Ingresá de nuevo en este celular.')
    case 'sin_permiso':
      return warn('Sin permiso', 'Esta cuenta ya no puede validar en la puerta.')
    default:
      return warn('No se pudo leer', 'Probá de nuevo')
  }
}

/**
 * Resultado de un QR de canje (deliver_reward). `lost`: las veces que desde este celular se mandó
 * la entrega de este mismo QR y quedó sin respuesta por la conexión. Si la base la registró en
 * alguna de esas, el premio figura entregado pero la persona no lo recibió. En otro momento, lo
 * entregó otro celular.
 */
function describeCanje(r: PrizeResult, key: number, lost: Attempt[], offset: number): Shown {
  const prize = r.prize ?? 'Premio'
  if (r.result === 'permitido') {
    return { key, tone: 'prize', ms: PRIZE_MS, prize, title: 'Entregá el premio', name: r.holder, detail: 'Dale el ticket o el producto' }
  }
  const bad = (title: string, detail: string | null, name: string | null = r.holder, ms: number | null = BAD_MS): Shown => ({ key, tone: 'bad', ms, title, name, detail })
  switch (r.reason) {
    case 'canje_no_registrado':
      return bad('Canje no válido', 'No es un canje de Rio', null)
    case 'canje_anulado':
      return bad('Canje anulado', `${prize}: se canceló, no lo entregues`)
    case 'canje_ya_entregado': {
      if (!r.previous_at) return bad('Ya entregado', `${prize}: ya se lo dieron`, r.holder, null)
      const delivered = new Date(r.previous_at).getTime()
      if (lost.some((a) => delivered >= a.from - CLOCK_SKEW_MS && delivered <= a.to + CLOCK_SKEW_MS)) {
        return bad('Ya entregado', `${prize}: se registró recién (${formatTime(r.previous_at)} h), cuando falló la conexión. Si no se lo diste, dáselo`, r.holder, null)
      }
      const by = [justNow(r.previous_at, offset), r.previous_by && `Lo entregó ${r.previous_by}`].filter(Boolean).join(' · ')
      return { ...bad('Ya entregado', null, r.holder, null), sector: prize, used: { when: `Entregado ${whenUsed(r.previous_at, offset)}`, by: by || null, here: false } }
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

const isIn = (t: Tone) => t === 'ok' || t === 'rrpp' || t === 'late'

/** La misma captura otra vez, enseguida de haber pasado: el "Ya validado" sale en el momento, sin preguntarle a la base. */
function describeBack({ shown, at }: { shown: Shown; at: number }, key: number, offset: number): Shown {
  const iso = new Date(at + offset).toISOString()
  return {
    key,
    tone: 'bad',
    ms: BACK_SHOW_MS,
    brief: true,
    title: shown.prize ? 'Ya entregado' : 'Ya validado',
    name: shown.name,
    detail: null,
    sector: shown.prize ?? shown.sector ?? shown.detail,
    used: { when: `${shown.prize ? 'Entregado' : 'Entró'} ${whenUsed(iso, offset)}`, by: [justNow(iso, offset), 'En este celular'].filter(Boolean).join(' · '), here: true },
  }
}

/** Segunda línea del registro de lecturas. */
function logDetail(s: LogEntry) {
  if (s.undone) return 'Ingreso deshecho'
  if (s.prize) return `Premio entregado · ${s.prize}`
  if (s.tone === 'test') return 'Prueba: no se gastó'
  if (s.fee) return `Multa ${formatMoney(s.fee)}${s.sector ? ` · ${s.sector}` : ''}`
  if (isIn(s.tone)) return [s.sector, s.detail].filter(Boolean).join(' · ') || 'Permitido'
  return s.name ? s.title : (s.detail ?? s.title)
}

/** Tarjetas: la que se estaba atendiendo (Infinity) pasa a "vista recién"; lo viejo se olvida. */
function release(seen: Map<string, number>) {
  const now = Date.now()
  for (const [code, at] of seen) {
    if (at === Infinity) seen.set(code, now)
    else if (now - at > CARD_DEDUPE_MS) seen.delete(code)
  }
}

const noopSubscribe = () => () => {}

// Reloj de minutos (para saber cuál es la fecha de hoy) sin Date.now() en el render.
const subscribeMinute = (cb: () => void) => {
  const id = window.setInterval(cb, 30_000)
  return () => window.clearInterval(id)
}
const getMinute = () => Math.floor(Date.now() / 60_000)
const getServerMinute = () => 0

/** La fecha "es esta noche" desde 6 h antes de abrir hasta 4 h después del cierre (igual que en la base). */
function isTonight(event: DoorEvent, now: number) {
  const start = new Date(event.starts_at).getTime()
  const end = event.ends_at ? new Date(event.ends_at).getTime() : start + 10 * HOUR
  return now >= start - 6 * HOUR && now <= end + 4 * HOUR
}
/** Una recarga cada tanto y nada más: si no se puede anotar, no se recarga. */
function mayReload() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < RELOAD_AGAIN_MS) return false
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()))
    return true
  } catch {
    return false
  }
}

function readSavedEvent() {
  try {
    return localStorage.getItem(EVENT_KEY)
  } catch {
    return null // sin almacenamiento: se usa la primera fecha
  }
}

/** El motor con las piezas reales del navegador (en las pruebas se le ponen otras). */
function createEngine(eventId: string) {
  return new DoorEngine(eventId, {
    rpc: (fn, args, signal) => doorSession.rpc(fn, args, signal),
    store: doorStore,
    device: deviceId(),
    hash: sha256,
    uuid: () => crypto.randomUUID(),
    now: () => Date.now(),
    onLine: () => navigator.onLine,
  })
}

const IDLE: Snapshot = { online: true, connecting: true, tickets: null, ready: false, syncedAt: null, pending: 0, count: null, duplicates: [], late: [], offset: 0, blocked: null, volatile: false }
const getIdle = () => IDLE

/**
 * Con mala señal se abre la copia guardada en el celular, que puede ser de otro día (o la página quedó
 * abierta desde entonces) y no traer la fecha de hoy: sus QR darían "Otra fecha". Cuando la nueva ya está
 * guardada (`ready`), se vuelve a cargar sola, aunque la cámara esté abierta: sin la fecha de hoy todo
 * lo que se lea es de prueba y no se pierde nada.
 */
function useFreshPage(events: DoorEvent[], builtAt: number, now: number, offset: number, ready: boolean) {
  const openedAt = useRef(0)
  useEffect(() => {
    openedAt.current ||= Date.now()
  }, [])
  const outdated = ready && !events.some((e) => isTonight(e, now))
  useEffect(() => {
    if (!outdated) return
    const isCopy = openedAt.current + offset - builtAt > COPY_MS
    if ((isCopy || now - builtAt > OLD_PAGE_MS) && mayReload()) location.reload()
  }, [outdated, offset, now, builtAt])
}

export function DoorApp({ events, staffName, isOrganizer, builtAt }: { events: DoorEvent[]; staffName: string; isOrganizer: boolean; builtAt: number }) {
  const canNfc = useSyncExternalStore(noopSubscribe, nfcSupported, () => false)

  // Fecha: la elegida ahora; si no, la de esta noche; si no, la última elegida en este celular o la más próxima.
  const saved = useSyncExternalStore(noopSubscribe, readSavedEvent, () => null)
  const [chosen, setChosen] = useState<string | null>(null)
  const minute = useSyncExternalStore(subscribeMinute, getMinute, getServerMinute)
  const mounted = minute > 0
  // (la de prueba, que solo ven los organizadores, nunca le gana a una real)
  const onNow = mounted ? events.filter((e) => isTonight(e, minute * 60_000)) : []
  const tonight = onNow.find((e) => !e.is_test) ?? onNow[0]
  const eventId = chosen ?? tonight?.id ?? (saved && events.some((e) => e.id === saved) ? saved : ((events.find((e) => !e.is_test) ?? events[0])?.id ?? ''))
  const event = events.find((e) => e.id === eventId) ?? null

  const [cameraOn, setCameraOn] = useState(false)
  const [opening, setOpening] = useState(false)
  const [torch, setTorch] = useState<boolean | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [searching, setSearching] = useState(false)
  const [nfcOn, setNfcOn] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [again, setAgain] = useState<Shown | null>(null) // sigue delante de la cámara algo que ya se atendió: qué había dado
  const [cardAgain, setCardAgain] = useState(false)
  const [shown, setShown] = useState<Shown | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])

  const videoRef = useRef<HTMLVideoElement>(null)
  const scannerRef = useRef<Scanner | null>(null)
  const nfcAbortRef = useRef<AbortController | null>(null)
  const readyAtRef = useRef(0) // desde cuándo la cámara acepta otra lectura
  const sheetRef = useRef(false)
  const searchedAtRef = useRef(0) // cuándo se abrió la búsqueda
  const [view] = useState(() => new InView<Attended>()) // los QR ya atendidos que pueden seguir delante
  const seenRef = useRef(new Map<string, number>()) // cuándo se apoyó por última vez cada tarjeta
  const passedRef = useRef(new Map<string, number>()) // entradas que pasaron por este celular, y cuándo
  const lostDeliveriesRef = useRef(new Map<string, Attempt[]>()) // entregas sin respuesta, por código del canje
  const hideTimerRef = useRef<number | undefined>(undefined)
  const againTimerRef = useRef<number | undefined>(undefined)
  const keyRef = useRef(0)
  const openRef = useRef(false) // hay un cartel en pantalla
  const lateRef = useRef<{ scanId: string; key: number; qr: string | null } | null>(null) // la lectura que está en pantalla
  const busyRef = useRef(false)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const wantAwakeRef = useRef(false)
  const audioRef = useRef<AudioContext | null>(null)

  // ---------- Motor: lista en el celular, validación y envío de lo pendiente ----------
  const engine = useMemo(() => {
    if (!mounted || !eventId) return null
    return createEngine(eventId)
  }, [mounted, eventId])
  const snap = useSyncExternalStore(engine?.subscribe ?? noopSubscribe, engine?.getSnapshot ?? getIdle, getIdle)

  useEffect(() => {
    if (!engine) return
    doorSession.reset() // pudo haber ingresado otra persona en este celular
    void engine.start()
    const back = () => {
      if (document.visibilityState === 'visible') engine.poke()
    }
    const gone = () => engine.dropped()
    window.addEventListener('online', back)
    window.addEventListener('offline', gone)
    document.addEventListener('visibilitychange', back)
    return () => {
      engine.stop()
      window.removeEventListener('online', back)
      window.removeEventListener('offline', gone)
      document.removeEventListener('visibilitychange', back)
    }
  }, [engine])

  // Deja todo listo para funcionar sin internet: el lector de QR y la página misma. Si se corta en el
  // medio, prueba de nuevo hasta que quede: recién ahí la puerta figura lista.
  const [prepared, setPrepared] = useState(false)
  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => false)
    void forgetOldLists()
    void warmUpReader().catch(() => {})
    return keepTrying([READER_WASM], () => setPrepared(true))
  }, [])

  // QR que pasaron de más mientras no había conexión. (en la de prueba, "Volver a empezar" borra las
  // entradas: que una ya no exista no avisa nada)
  const duplicates = event?.is_test ? snap.duplicates.filter((d) => !d.gone) : snap.duplicates
  const clashes = duplicates.length

  const quiet = !opening && !searching && !busy && !shown && !snap.pending && snap.late.length + clashes === 0
  const settled = events.length === 0 || (snap.online && !snap.connecting)
  useFreshPage(events, builtAt, minute * 60_000 + snap.offset, snap.offset, mounted && prepared && quiet && settled)

  // Con ingresos sin mandar, cerrar la página pide confirmación (igual quedan guardados).
  const pending = snap.pending
  useEffect(() => {
    if (!pending) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending])

  // ---------- Feedback: vibración, sonido, pantalla encendida ----------
  const unlockAudio = useCallback(() => {
    try {
      // En iPhone suena aunque el celular esté en silencio.
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
      if (session) session.type = 'playback'
      audioRef.current = audioRef.current ?? new AudioContext()
      if (audioRef.current.state !== 'running') void audioRef.current.resume()
    } catch {
      /* sin sonido */
    }
  }, [])

  /** `used`: ya se había usado. Tres golpes largos que bajan: no se confunde con "pasa" ni con otro rechazo. */
  const feedback = useCallback((tone: Tone, used = false) => {
    const good = (isIn(tone) && tone !== 'late') || tone === 'test'
    try {
      navigator.vibrate?.(tone === 'prize' || tone === 'late' ? [120, 70, 120, 70, 120] : good ? 150 : used ? [400, 120, 400, 120, 400] : [250, 100, 250])
    } catch {
      /* opcional */
    }
    const ctx = audioRef.current
    if (!ctx) return
    try {
      const t0 = ctx.currentTime
      const tones: [number, number, number][] =
        tone === 'prize'
          ? [[784, 0, 0.11], [988, 0.12, 0.11], [1319, 0.24, 0.11], [1568, 0.36, 0.28]]
          : tone === 'late'
            ? [[659, 0, 0.16], [880, 0.2, 0.16], [659, 0.4, 0.3]] // entra, pero hay que frenarlo y cobrarle
          : good
            ? [[988, 0, 0.11], [1319, 0.12, 0.22]]
            : used
              ? [[466, 0, 0.2], [330, 0.24, 0.2], [185, 0.48, 0.5]]
              : [[196, 0, 0.2], [196, 0.26, 0.34]]
      for (const [freq, start, dur] of tones) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = good || tone === 'prize' || tone === 'late' ? 'sine' : 'square'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.0001, t0 + start)
        gain.gain.exponentialRampToValueAtTime(osc.type === 'sine' ? 0.35 : used ? 0.26 : 0.16, t0 + start + 0.015)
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
    wantAwakeRef.current = on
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

  // Al volver a la app (se bloqueó, entró una llamada) el celular soltó la pantalla y el sonido.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== 'visible') return
      if (wantAwakeRef.current) void keepAwake(true)
      if (audioRef.current && audioRef.current.state !== 'running') void audioRef.current.resume().catch(() => {})
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [keepAwake])

  // ---------- Resultado ----------
  const hide = useCallback(() => {
    window.clearTimeout(hideTimerRef.current)
    setShown(null)
    openRef.current = false
    lateRef.current = null
    readyAtRef.current = 0
    view.resume()
    release(seenRef.current) // la tarjeta se ignora desde que se cierra el cartel, no desde que se leyó
  }, [view])

  const show = useCallback(
    (s: Shown) => {
      setShown(s)
      openRef.current = true
      setLog((prev) => [{ ...s, at: Date.now() }, ...prev].slice(0, 30))
      feedback(s.tone, s.tone === 'bad' && (s.ms === null || !!s.used))
      window.clearTimeout(hideTimerRef.current)
      if (s.ms !== null) hideTimerRef.current = window.setTimeout(hide, s.ms)
      if (isIn(s.tone) && s.scan) passedRef.current.set(s.scan.ticketId, Date.now() + (engine?.getSnapshot().offset ?? 0))
      readyAtRef.current = isIn(s.tone) && !s.fee ? Date.now() + NEXT_MS : s.brief ? Date.now() + BACK_HOLD_MS : Infinity
    },
    [engine, feedback, hide],
  )

  /** El ingreso anterior de esta entrada, ¿fue por este celular? (si después se deshizo y entró por otro, no) */
  const passedHere = useCallback((r: Checked) => {
    const at = r.ticket_id ? passedRef.current.get(r.ticket_id) : undefined
    return at !== undefined && (!r.previous_at || Math.abs(Date.parse(r.previous_at) - at) < CLOCK_SKEW_MS)
  }, [])

  // ---------- Premios: siempre con la base (sin conexión no se entregan) ----------
  const deliver = useCallback(
    async (value: string): Promise<Shown> => {
      const code = redemptionCode(value)
      const offset = engine?.getSnapshot().offset ?? 0 // para comparar con la hora de la base
      const from = Date.now() + offset
      const lost = lostDeliveriesRef.current.get(code) ?? []
      const data = await askDoor<PrizeResult>('deliver_reward', { _event_id: eventId, _value: value }, DELIVER_TIMEOUT_MS)
      keyRef.current += 1
      if (data) {
        lostDeliveriesRef.current.delete(code)
        return describeCanje(data, keyRef.current, lost, offset)
      }
      // Pudo haberse registrado igual: se recuerda para explicarlo si al reintentar ya figura entregado.
      lostDeliveriesRef.current.set(code, [...lost, { from, to: Date.now() + offset }])
      return { key: keyRef.current, tone: 'warn', ms: BAD_MS, title: 'Sin conexión', name: null, detail: 'No entregues el premio todavía: volvé a escanear el QR' }
    },
    [engine, eventId],
  )

  // ---------- Validación ----------
  const validate = useCallback(
    async (method: ScanMethod, raw: string) => {
      const value = raw.trim()
      if (!engine || !value || busyRef.current) return
      busyRef.current = true
      if (method === 'nfc') {
        release(seenRef.current)
        seenRef.current.set(value, Infinity)
      } else if (method === 'qr') {
        view.set(value, null)
      }
      readyAtRef.current = Infinity
      window.clearTimeout(hideTimerRef.current)
      setShown(null)
      openRef.current = false
      setAgain(null)
      setCardAgain(false)
      setBusy(true)
      lateRef.current = null // lo que conteste tarde la base ya no es de quien está adelante
      let s: Shown | null = null
      let ticketId: string | null | undefined
      try {
        if (method !== 'nfc' && value.includes('/canje/')) {
          s = await deliver(value)
        } else {
          const r = await engine.check(method, value)
          if (r.reason === 'es_canje') s = await deliver(value)
          else {
            keyRef.current += 1
            s = describe(r, keyRef.current, engine.getSnapshot().offset, passedHere(r))
            ticketId = r.ticket_id
            lateRef.current = { scanId: r.scanId, key: s.key, qr: method === 'qr' ? value : null }
          }
        }
      } finally {
        busyRef.current = false
        setBusy(false)
        readyAtRef.current = 0
      }
      if (s.tone === 'warn') {
        // Que se pueda reintentar enseguida.
        seenRef.current.delete(value)
        view.forget((text) => text === value)
      } else if (method === 'qr') {
        const passed = isIn(s.tone) || s.prize ? { shown: s, at: Date.now() } : undefined
        view.set(value, { shown: s, ticketId, passed })
      }
      show(s)
    },
    [engine, view, deliver, passedHere, show],
  )

  // La base contestó tarde y cambia lo que se mostró: ahora sí entra. Si ese cartel ya se cerró, puede
  // haber otra persona adelante: no se muestra el verde, queda un aviso con el nombre.
  useEffect(() => {
    if (!engine) return
    return engine.onLate((scanId, r) => {
      if (lateRef.current?.scanId !== scanId) return false
      const { key, qr } = lateRef.current
      lateRef.current = null
      setLog((prev) => prev.filter((l) => l.key !== key))
      keyRef.current += 1
      const shown = describe(r, keyRef.current, engine.getSnapshot().offset)
      // Su QR sigue delante: ya está atendido, que no se lea de nuevo encima del verde.
      view.resume()
      if (qr) view.set(qr, { shown, ticketId: r.ticket_id, passed: { shown, at: Date.now() } })
      show(shown)
      return true
    })
  }, [engine, view, show])

  /** Pasó la persona que se había apartado: queda en el registro como cualquier ingreso. */
  function onLatePassed(l: Late) {
    keyRef.current += 1
    const entry = describe(l.result, keyRef.current, snap.offset)
    setLog((prev) => [{ ...entry, at: Date.now() }, ...prev].slice(0, 30))
    if (entry.scan) passedRef.current.set(entry.scan.ticketId, Date.now() + snap.offset)
    engine?.dismissLate(l.id)
  }

  // Suena cuando aparece uno de esos.
  const heardRef = useRef(0)
  useEffect(() => {
    if (clashes > heardRef.current) feedback('bad')
    heardRef.current = clashes
  }, [clashes, feedback])

  /**
   * Atiende el QR al que apuntan: el más centrado. Si en la pantalla hay dos (dos entradas en la misma
   * página), el otro no se gasta solo: hay que llevarlo al centro.
   *
   * Uno ya atendido que sigue delante no se vuelve a validar: queda una franja, sin frenar la fila. Si
   * se fue un momento (BACK_MS, en view.ts) y vuelve, "Ya validado" en rojo unos segundos: puede ser otra persona con
   * la misma captura. Si se fue del todo (GONE_MS), se valida de nuevo y el rojo queda hasta que lo toquen.
   *
   * Con un ingreso en pantalla la cámara sigue mirando (para saber si el QR se va y vuelve), pero no
   * atiende a nadie hasta `readyAtRef`.
   */
  const onCodes = useCallback(
    async (found: Sighting[], watched: number, light: number) => {
      const seen = view.look(found, watched, light)
      if (!seen || Date.now() < readyAtRef.current) return
      if (seen.how === 'nuevo') {
        await validate('qr', seen.text)
        return
      }
      const was = view.get(seen.text)
      if (seen.how === 'volvio' && was?.passed) {
        if (openRef.current && was.shown.brief) return view.set(seen.text, was) // ese mismo rojo está en pantalla
        keyRef.current += 1
        const shown = describeBack(was.passed, keyRef.current, engine?.getSnapshot().offset ?? 0)
        view.set(seen.text, { ...was, shown })
        lateRef.current = null
        setAgain(null)
        show(shown)
        return
      }
      if (openRef.current) return // el verde se ve entero; si después sigue ahí, sale la franja
      setAgain(was?.shown ?? null) // (es siempre el mismo objeto: no se redibuja en cada cuadro)
      window.clearTimeout(againTimerRef.current)
      againTimerRef.current = window.setTimeout(() => setAgain(null), AGAIN_MS)
    },
    [engine, view, show, validate],
  )

  const onCard = useCallback(
    (uid: string) => {
      const now = Date.now()
      const at = seenRef.current.get(uid) ?? 0
      if (now < readyAtRef.current) return
      if (at === Infinity || now - at < CARD_DEDUPE_MS) {
        setCardAgain(true)
        window.clearTimeout(againTimerRef.current)
        againTimerRef.current = window.setTimeout(() => setCardAgain(false), 2500)
        return
      }
      void validate('nfc', uid)
    },
    [validate],
  )

  // Los lectores (cámara y NFC) llaman siempre a la última versión.
  const onCodesRef = useRef(onCodes)
  const onCardRef = useRef(onCard)
  useEffect(() => {
    onCodesRef.current = onCodes
    onCardRef.current = onCard
  }, [onCodes, onCard])

  // ---------- Cámara (QR) ----------
  const stopCamera = useCallback(() => {
    scannerRef.current?.stop()
    scannerRef.current = null
    setCameraOn(false)
    setOpening(false)
    setTorch(null)
    setRecovering(false)
  }, [])

  async function startCamera() {
    unlockAudio()
    setNotice(null)
    const video = videoRef.current
    if (!video || scannerRef.current) return
    setOpening(true)
    const scanner = new Scanner(video, {
      onCodes: (codes, watched, light) => onCodesRef.current(codes, watched, light),
      active: () => !sheetRef.current && readyAtRef.current !== Infinity,
      onState: (s) => {
        setTorch(s.torch)
        setRecovering(s.recovering)
      },
      onLost: (err) => {
        stopCamera()
        setNotice(cameraErrorMessage(err))
      },
    })
    scannerRef.current = scanner
    try {
      setCameraOn(true) // el video tiene que estar a la vista para que iPhone lo reproduzca
      await scanner.start()
      if (scannerRef.current !== scanner) return
      setOpening(false)
      void keepAwake(true)
    } catch (err) {
      if (scannerRef.current !== scanner) return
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
        (uid) => onCardRef.current(uid),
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
      window.clearTimeout(againTimerRef.current)
      setAgain(null)
      setCardAgain(false)
    }
  }, [stopCamera, keepAwake, hide])

  function openSearch(open: boolean) {
    sheetRef.current = open
    if (open) searchedAtRef.current = Date.now()
    else if (Date.now() - searchedAtRef.current >= GONE_MS) view.clear() // tapada ese rato: lo que haya delante es de nuevo
    if (open) unlockAudio()
    setSearching(open)
  }

  function onEventChange(id: string) {
    setChosen(id)
    setLog([])
    seenRef.current.clear()
    view.clear()
    lostDeliveriesRef.current.clear()
    try {
      localStorage.setItem(EVENT_KEY, id)
    } catch {
      /* opcional */
    }
  }

  function onManual(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busyRef.current) return
    unlockAudio()
    const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement
    const value = input.value.replace(/^\s*ticket:/i, '') // el identificador interno no es un código
    input.value = ''
    input.blur()
    void validate('manual', value)
  }

  /** Devuelve por qué no se pudo, o null si se deshizo. */
  async function undo(entry: Shown): Promise<string | null | undefined> {
    if (!engine || !entry.scan) return
    if (!confirm(`¿Deshacer el ingreso de ${entry.name ?? 'esta persona'}? Su QR vuelve a valer.`)) return
    const r = await engine.undo(entry.scan.id, entry.scan.ticketId)
    if (r === 'ok') {
      passedRef.current.delete(entry.scan.ticketId)
      view.forget((_, was) => was?.ticketId === entry.scan!.ticketId) // vuelve a valer
      setLog((prev) => prev.map((l) => (l.key === entry.key ? { ...l, undone: true } : l)))
      return null
    }
    return {
      sin_conexion: 'Para deshacer hace falta conexión. Probá en un momento.',
      fuera_de_plazo: 'Pasaron más de 10 minutos: lo puede deshacer un organizador.',
      ya_se_deshizo: 'Esa entrada ya se deshizo una vez: ahora la tiene que deshacer un organizador.',
      error: 'No se pudo deshacer.',
    }[r]
  }

  if (events.length === 0) {
    return (
      <main className="door-app" data-puerta="sin-fechas" data-lector={READER_WASM}>
        <DoorTop staffName={staffName} isOrganizer={isOrganizer} pending={0} online />
        <div className="empty">
          <p className="empty-title">No hay fechas publicadas</p>
          <p>Cuando se publique la próxima, la vas a poder elegir acá.</p>
        </div>
      </main>
    )
  }

  // Con la hora de la base, que es la que decide: la del celular puede estar mal.
  const wrongNight = !!event && mounted && !isTonight(event, minute * 60_000 + snap.offset)
  const status = <DoorStatus snap={snap} prepared={prepared} />
  // Se ven igual con la cámara abierta: tapados no sirven.
  const alerts = (
    <>
      {snap.blocked === 'sesion' && (
        <p className="door-warning" role="alert">
          Se venció la sesión en este celular. <Link href="/panel/ingresar?next=/panel/puerta">Ingresá de nuevo</Link>
        </p>
      )}
      {snap.blocked === 'permiso' && (
        <p className="door-warning" role="alert">
          Esta cuenta ya no puede validar. <Link href="/panel/ingresar?next=/panel/puerta">Ingresá con otra</Link>
        </p>
      )}
      {snap.volatile && pending > 0 && (
        <p className="door-warning" role="alert">
          No cierres esta página: hay ingresos sin mandar y este celular no los puede guardar.
        </p>
      )}
      {wrongNight && (
        <p className="door-warning" role="alert">
          Esta fecha no es la de hoy: podés probar, pero los QR no se gastan.
        </p>
      )}
      {Math.abs(snap.offset) > BAD_CLOCK_MS && (
        <p className="door-warning" role="alert">
          La hora de este celular está mal. Ponela en automático en los ajustes.
        </p>
      )}
    </>
  )
  const toAttend = (
    <>
      <LateList items={snap.late} onPassed={onLatePassed} />
      <Duplicates items={duplicates} onDismiss={(id) => engine?.dismissDuplicate(id)} />
    </>
  )

  return (
    // `data-lector`: public/sw.js guarda también lo que figura acá (ver ahí).
    <main className="door-app" data-puerta="lista" data-lector={READER_WASM}>
      <DoorTop staffName={staffName} isOrganizer={isOrganizer} pending={pending} online={snap.online} />

      <label className="door-event">
        <span className="label">Fecha{event?.is_test && <span className="door-test">Prueba</span>}</span>
        <select className="input" value={eventId} onChange={(e) => onEventChange(e.target.value)}>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.is_test ? 'Prueba · ' : ''}{formatShortNight(e.starts_at)} · {e.name}
            </option>
          ))}
        </select>
      </label>

      {!cameraOn && alerts}
      {!cameraOn && toAttend}

      <div className="door-now">
        <div className="door-count" aria-live="polite">
          <span className="door-count-value">{snap.count ?? '–'}</span>
          <span className="door-count-label">{snap.count === 1 ? 'ingreso' : 'ingresos'}</span>
        </div>
        {status}
      </div>

      <div className={`door-camera${cameraOn ? ' is-on' : ''}`}>
        <video ref={videoRef} playsInline muted aria-label="Cámara para escanear QR" />
        <span className="door-camera-frame" aria-hidden="true" />
        {cameraOn && (
          <>
            <div className="door-camera-top">
              <p className="door-camera-count">
                <strong>{snap.count ?? '–'}</strong> {snap.count === 1 ? 'ingreso' : 'ingresos'}
              </p>
              {status}
              {alerts}
            </div>
            {(busy || opening || recovering) && <span className="door-busy">{opening || recovering ? 'Abriendo la cámara…' : 'Validando…'}</span>}
            {again && !busy && <Again shown={again} />}
            <div className="door-camera-bar">
              {torch !== null && (
                <button type="button" className="btn btn-secondary" aria-pressed={torch} onClick={() => void scannerRef.current?.toggleTorch()}>
                  Linterna
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => openSearch(true)}>
                Buscar
              </button>
              <button type="button" className="btn btn-secondary" onClick={stopCamera}>
                Cerrar
              </button>
            </div>
            {!again && <div className="door-camera-alerts">{toAttend}</div>}
          </>
        )}
      </div>

      <div className="door-actions">
        <button type="button" className="btn btn-xl" onClick={() => void startCamera()}>
          Escanear QR
        </button>
        <button type="button" className="btn btn-secondary btn-tall" onClick={() => openSearch(true)}>
          Buscar por nombre
        </button>
        {canNfc && (
          <button type="button" className={`btn btn-secondary btn-tall${nfcOn ? ' is-listening' : ''}`} onClick={toggleNfc}>
            {nfcOn ? 'Leyendo tarjetas · tocar para frenar' : 'Leer tarjetas NFC'}
          </button>
        )}
      </div>
      {nfcOn && (
        <p className="door-hint" role="status">
          {cardAgain ? 'Esa tarjeta se leyó recién. Esperá unos segundos y apoyala de nuevo.' : 'Apoyá la tarjeta en el dorso del celular. Queda escuchando: una tras otra.'}
        </p>
      )}
      {notice && <p className="door-notice" role="status">{notice}</p>}

      <section aria-labelledby="door-log-title">
        <h2 id="door-log-title" className="block-title">Últimas lecturas</h2>
        {log.length === 0 ? (
          <p className="muted small">Todavía no se validó nada desde este celular.</p>
        ) : (
          <ul className="list">
            {log.map((entry) => (
              <li key={entry.key} className={`door-log is-${entry.undone ? 'warn' : entry.tone}`}>
                <span className="door-log-mark" aria-hidden="true">{entry.undone ? '↺' : entry.tone === 'bad' || entry.tone === 'warn' ? '✕' : '✓'}</span>
                <div className="door-log-body">
                  <p className="door-log-main">{entry.name ?? entry.title}</p>
                  <p className="muted small">{logDetail(entry)}</p>
                </div>
                {entry.scan && !entry.undone && minute * 60_000 - entry.at < UNDO_MS && (
                  <button type="button" className="door-undo" onClick={() => void undo(entry).then((e) => e && setNotice(e))}>
                    Deshacer
                  </button>
                )}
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

      {searching && engine && (
        <GuestSearch
          eventId={eventId}
          engine={engine}
          version={snap}
          onClose={() => openSearch(false)}
          onAdmit={async (ticketId) => {
            // Si se está validando otra lectura, primero termina esa: si no, el verde sería de otra persona.
            while (Date.now() < readyAtRef.current) await new Promise((ok) => setTimeout(ok, 50))
            await validate('manual', `ticket:${ticketId}`)
          }}
        />
      )}
      {shown && <ResultScreen key={shown.key} shown={shown} onClose={hide} onUndo={undo} />}
    </main>
  )
}

/** Conexión y lista, en una línea: lo que hay que mirar antes de abrir la puerta. */
function DoorStatus({ snap, prepared }: { snap: Snapshot; prepared: boolean }) {
  const left = snap.pending ? ` · ${snap.pending} por mandar` : ''
  if (snap.blocked === 'permiso') return <span className="door-status is-bad">Sin permiso{left}</span>
  if (snap.tickets === null) {
    return <span className={`door-status ${snap.online ? 'is-wait' : 'is-bad'}`}>{snap.online ? 'Bajando la lista…' : 'Sin conexión y sin lista'}</span>
  }
  if (snap.connecting && !snap.blocked) return <span className="door-status is-wait">Conectando…{left}</span>
  if (snap.blocked === 'sesion') return <span className="door-status is-off">Sesión vencida, sigue validando{left}</span>
  if (!snap.online) return <span className="door-status is-off">Sin conexión, sigue validando{left}</span>
  if (!prepared) return <span className="door-status is-wait">Guardando la puerta en el celular…{left}</span>
  return (
    <span className={`door-status ${snap.ready ? 'is-on' : 'is-wait'}`}>
      En línea · {snap.tickets} QR en la lista{left}
    </span>
  )
}

/** Se le dijo que espere y al final su entrada estaba bien. */
function LateList({ items, onPassed }: { items: Late[]; onPassed: (l: Late) => void }) {
  if (!items.length) return null
  return (
    <div className="door-clash is-ok" role="status">
      {items.map((l) => (
        <p key={l.id} className="door-late">
          <strong>Ya puede pasar: {l.result.holder ?? 'la persona que apartaste'}{l.result.late_fee ? ` · Cobrar ${formatMoney(l.result.late_fee)}` : ''}</strong>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPassed(l)}>
            Pasó
          </button>
        </p>
      ))}
    </div>
  )
}

function Duplicates({ items, onDismiss }: { items: Duplicate[]; onDismiss: (id: string) => void }) {
  if (!items.length) return null
  const d = items[0]
  return (
    <div className="door-clash" role="alert">
      <p>
        <strong>
          {d.gone ? 'Entró un QR que ya no existe' : d.old ? 'Entró un QR que ya no valía' : d.previousAt ? 'Un QR entró dos veces' : 'Entró un QR anulado'}
          {d.holder ? `: ${d.holder}` : ''}
        </strong>
        {d.previousAt ? ` (${formatTime(d.previousAt)} y ${formatTime(d.at)} h)` : ''}. Pasó sin conexión.
        {d.old && !d.previousAt ? ' La entrada se había pasado a otra persona, que puede entrar.' : ''}
      </p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDismiss(d.id)}>
        Entendido{items.length > 1 ? ` (1 de ${items.length})` : ''}
      </button>
    </div>
  )
}

/** Algo que ya se atendió sigue delante de la cámara: se avisa grande, sin tapar ni frenar. */
function Again({ shown }: { shown: Shown }) {
  const passed = isIn(shown.tone)
  return (
    <div className={`door-again is-${passed ? 'in' : shown.tone}`} role="status">
      <strong>{passed ? 'Ya validado' : shown.tone === 'prize' ? 'Ya entregado' : shown.title}</strong>
      {shown.name && <span>{shown.name}</span>}
    </div>
  )
}

const ICONS: Record<Icon | 'no' | 'si' | 'premio', string> = {
  si: 'M11 25l8.5 8.5L37 15',
  no: 'M8 8l32 32M40 8L8 40',
  premio: 'M9 23v16h30V23M6 15h36v8H6zM24 15v24M24 15c-3-8-13-8-11-2 .6 1.8 5 2 11 2zM24 15c3-8 13-8 11-2-.6 1.8-5 2-11 2z',
  anulado: 'M24 7a17 17 0 1 0 0 34 17 17 0 0 0 0-34zM12 12l24 24',
  fecha: 'M8 12h32v28H8zM8 21h32M16 7v9M32 7v9M19 26l10 9M29 26l-10 9',
  nada: 'M17 18a7 7 0 1 1 10.5 6c-2.4 1.4-3.5 2.8-3.5 5.5M24 37v.5',
}

/** Resultado a pantalla completa. Se cierra solo o con un toque; "Ya validado", solo con un toque (si volvió enseguida, solo). */
function ResultScreen({ shown, onClose, onUndo }: { shown: Shown; onClose: () => void; onUndo: (s: Shown) => Promise<string | null | undefined> }) {
  const { used, ms, fee } = shown
  const [undoing, setUndoing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const since = useRef(0)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    since.current = Date.now()
    next.current?.focus({ preventScroll: true })
  }, [shown.key])
  if (fee) {
    return (
      <div className="door-result is-late" role="alert">
        <Logo className="door-result-logo" />
        <div className="door-result-inner">
          <p className="door-result-title">{shown.title}</p>
          <p className="door-result-fee">
            <span className="door-result-for">Cobrar</span>
            {formatMoney(fee)}
          </p>
          {shown.name && <p className="door-result-name">{shown.name}</p>}
          {shown.sector && <p className="door-result-sector">{shown.sector}</p>}
          {problem && <p className="door-result-detail">{problem}</p>}
        </div>
        <button
          ref={next}
          type="button"
          className="door-result-next"
          disabled={undoing}
          onClick={() => {
            if (Date.now() - since.current > TOUCH_MS) onClose()
          }}
        >
          Pagó, que pase
        </button>
        {shown.scan && (
          <button
            type="button"
            className="door-result-nopay"
            disabled={undoing}
            onClick={async () => {
              setUndoing(true)
              const failed = await onUndo(shown)
              setUndoing(false)
              if (failed === null) onClose()
              else if (failed) setProblem(failed)
            }}
          >
            {undoing ? 'Un momento…' : 'No paga, no entra'}
          </button>
        )}
      </div>
    )
  }
  const icon = shown.prize ? 'premio' : isIn(shown.tone) || shown.tone === 'test' ? 'si' : (shown.icon ?? 'no')

  return (
    <div
      className={`door-result is-${shown.tone}`}
      role="alert"
      onClick={() => {
        if (fee) return // un toque sin querer no puede dar por cobrada la multa
        if ((ms !== null && !used) || Date.now() - since.current > TOUCH_MS) onClose()
      }}
    >
      <Logo className="door-result-logo" />
      <div className="door-result-inner" key={shown.key}>
        <div className="door-result-icon" aria-hidden="true">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={shown.prize || shown.icon ? 3.5 : 4} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[icon]} /></svg>
        </div>
        <p className={`door-result-title${used ? ' is-used' : ''}`}>{shown.title}</p>
        {shown.prize && <p className="door-result-prize">{shown.prize}</p>}
        {shown.name && (
          <p className="door-result-name">
            {shown.prize && <span className="door-result-for">A nombre de </span>}
            {shown.name}
          </p>
        )}
        {shown.sector && <p className="door-result-sector">{shown.sector}</p>}
        {used?.when && <p className="door-result-when">{used.when}</p>}
        {used?.by && <p className={`door-result-by${used.here ? ' is-here' : ''}`}>{used.by}</p>}
        {shown.detail && <p className="door-result-detail">{shown.detail}</p>}
        {shown.points ? <p className="door-result-points">+{formatPoints(shown.points)}</p> : null}
      </div>
      {ms !== null && (
        <div className="door-result-progress">
          <span key={shown.key} style={{ animationDuration: `${ms}ms` }} />
        </div>
      )}
      {ms === null || shown.tone === 'bad' ? (
        <button ref={next} type="button" className="door-result-next">
          Seguir
        </button>
      ) : (
        <p className="door-result-hint">{shown.prize ? 'Tocá cuando se lo diste' : 'Tocá para seguir'}</p>
      )}
    </div>
  )
}

function DoorTop({ staffName, isOrganizer, pending, online }: { staffName: string; isOrganizer: boolean; pending: number; online: boolean }) {
  return (
    <header className="door-top">
      <div className="brand">
        <Logo className="brand-logo" />
        <span className="brand-sep" aria-hidden="true" />
        <h1 className="brand-pass">PUERTA</h1>
        {staffName && <span className="door-staff">{staffName}</span>}
      </div>
      {isOrganizer ? (
        <Link
          href="/panel/eventos"
          className="nav-link"
          onClick={(e) => {
            if (pending && !confirm(`Falta mandar ${pending === 1 ? '1 ingreso' : `${pending} ingresos`}. Se manda igual, pero no cierres la página. ¿Salir de la puerta?`)) e.preventDefault()
          }}
        >
          Panel
        </Link>
      ) : (
        <LogoutForm
          from="panel"
          className="nav-link door-logout"
          ask={() => {
            if (pending) {
              alert('Hay ingresos que todavía no se mandaron. Esperá a que vuelva la conexión para salir.')
              return false
            }
            // Salir borra la lista del celular: sin conexión quedaría sin validar y sin poder volver a ingresar.
            if (!online) {
              alert('Sin conexión no se puede salir. Probá cuando vuelva la señal.')
              return false
            }
            return confirm('¿Salir de la puerta en este celular? Para volver hay que ingresar de nuevo.')
          }}
        >
          Salir
        </LogoutForm>
      )}
    </header>
  )
}
