/**
 * Motor de la puerta. No sabe nada de React ni de la cámara: recibe lecturas y contesta si entra.
 *
 * Cómo decide:
 * 1. Con conexión manda la base: es la única que sabe lo que escanearon los otros celulares.
 * 2. Cada lectura lleva un identificador: mandarla dos veces da la misma respuesta. Por eso, si la
 *    base se demora, se vuelve a preguntar enseguida sin riesgo, y una respuesta que se perdió en
 *    el camino nunca se convierte en un "Ya usado" para alguien que no entró.
 * 3. Si igual no contesta en CUTOFF_MS, o se sabe que no hay conexión, decide en el momento con la
 *    lista de la fecha que tiene bajada, y manda el ingreso apenas puede.
 *
 * Los imports son solo de tipos: así se puede probar con Node, sin navegador.
 */

export type ScanMethod = 'qr' | 'nfc' | 'manual'
export type TicketStatus = 'valido' | 'usado' | 'anulado'

/** Un QR de la lista: [id, código cifrado, nombre, sector, tipo, estado, usado a las, rrpp, de quién, número en la compra, códigos viejos, lectura que lo usó]. */
export type ListRow = [
  id: string,
  hash: string,
  holder: string | null,
  sector: string | null,
  kind: string,
  status: TicketStatus,
  usedAt: string | null,
  rrpp: boolean,
  issuer: string | null,
  position: number | null,
  oldHashes: string[] | null,
  usedByScan: string | null,
]

export type DoorResult = {
  result: 'permitido' | 'rechazado'
  reason: string | null
  kind: string | null
  holder: string | null
  sector: string | null
  previous_at: string | null
  previous_by?: string | null
  other_event?: string | null
  points?: number | null
  rrpp?: boolean | null
  ticket_id?: string | null
  count?: number
  /** Antes o después de la noche: se revisó, pero no se gastó. */
  test?: boolean
  repeated?: boolean
}

export type Checked = DoorResult & {
  /** Identificador de la lectura (sirve para deshacerla). */
  scanId: string
  /** Lo decidió este celular con su lista. */
  offline: boolean
}

export type QueuedScan = {
  id: string
  eventId: string
  ticketId: string
  method: ScanMethod
  at: string
  holder: string | null
}

export type Duplicate = { id: string; holder: string | null; at: string; previousAt: string | null }

export type SavedList = {
  eventId: string
  rows: ListRow[]
  cursor: string
  total: number
  status: string
  opensAt: string
  closesAt: string
  offset: number
  syncedAt: number
  count: number
}

type SyncReply = {
  now: string
  cursor: string
  full: boolean
  status: string
  opens_at: string
  closes_at: string
  total: number
  count: number
  tickets: ListRow[]
}

export type RpcError = { code?: string; message?: string; status?: number }
export type Rpc = (fn: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ data: unknown; error: RpcError | null }>

export type Store = {
  loadList(eventId: string): Promise<SavedList | null>
  saveList(list: SavedList): Promise<void>
  loadQueue(): Promise<QueuedScan[]>
  putQueue(scan: QueuedScan): Promise<void>
  dropQueue(id: string): Promise<void>
}

export type Deps = {
  rpc: Rpc
  store: Store
  device: string
  hash(text: string): Promise<string>
  uuid(): string
  now(): number
  onLine(): boolean
}

export type Snapshot = {
  /** Hay conversación con la base. */
  online: boolean
  /** Todavía no contestó ninguna vez desde que se abrió la página. */
  connecting: boolean
  /** null: todavía no se bajó ninguna vez. */
  tickets: number | null
  /** La lista está completa (la misma cantidad que tiene la base). */
  ready: boolean
  syncedAt: number | null
  pending: number
  count: number | null
  duplicates: Duplicate[]
  /** 'sesion': hay que ingresar de nuevo. 'permiso': la cuenta ya no es de la puerta. */
  blocked: 'sesion' | 'permiso' | null
  /** No se pudo guardar en el celular: no cerrar la página con ingresos sin mandar. */
  volatile: boolean
}

export const CUTOFF_MS = 1500 // lo máximo que espera una persona parada en la puerta
const CUTOFF_SHAKY_MS = 900 // la lectura anterior no tuvo respuesta: se espera menos
const HEDGE_MS = [350, 800] // si no contestó en este tiempo, se vuelve a preguntar (la misma lectura)
const SCAN_TIMEOUT_MS = 10_000 // después de esto se deja de esperar la respuesta tardía
const FIRST_TIMEOUT_MS = 8000 // sin lista bajada no queda otra que esperar a la base
const SYNC_TIMEOUT_MS = 3000
const SEND_TIMEOUT_MS = 3000
const FAILS_TO_OFFLINE = 2 // una respuesta perdida no es un corte; dos seguidas, sí
const FULL_SYNC_TIMEOUT_MS = 20_000
const SLOW_MS = 1200 // una base que contesta más lento que esto no sirve para decidir en la fila
const POLL_ONLINE_MS = 4000
const POLL_OFFLINE_MS = 2000
const FULL_EVERY_MS = 10 * 60_000
const SEND_LANES = 6
const RETRY_MAX_MS = 4000

/** No hubo respuesta. `slow`: se demoró; si no, la red falló en el momento. */
class Timeout extends Error {
  readonly slow: boolean
  constructor(message: string, slow = false) {
    super(message)
    this.slow = slow
  }
}

type Reply<T> = { data: T | null; error: RpcError | null }

/** El código de un QR, venga con la dirección completa o suelto (igual que en la base). */
export function codeOf(raw: string) {
  return raw.trim().slice(0, 300).replace(/^.*\/qr\//, '').replace(/[?#/].*$/, '')
}

/** Adapta la respuesta de supabase-js: una falla de red (sin estado HTTP) es "no contestó", no un error de la base. */
export function fromPostgrest(r: { data: unknown; error: { code?: unknown; message?: string } | null; status?: number }): { data: unknown; error: RpcError | null } {
  if (r.error && !r.status) throw new Timeout(r.error.message ?? 'red')
  return { data: r.data, error: r.error ? { code: String(r.error.code ?? ''), message: r.error.message, status: r.status } : null }
}

function isAuthError(e: RpcError) {
  return e.status === 401 || e.code === '42501' || (e.code ?? '').startsWith('PGRST30')
}
/** Un error de la función (no de la conexión): reintentar no cambia nada. */
function isDefinitive(e: RpcError) {
  return !!e.code && !/^(5[37]|08|40|55|PGRST00)/.test(e.code) && (e.status === undefined || (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429))
}

export class DoorEngine {
  readonly eventId: string
  private readonly deps: Deps
  private rows = new Map<string, ListRow>()
  private byHash = new Map<string, string>()
  private oldHash = new Map<string, string>()
  private list: Omit<SavedList, 'rows'> | null = null
  private queue = new Map<string, QueuedScan>()
  /** Lecturas que se mandaron y no tuvieron respuesta: al volver a leer ese QR se repite el mismo identificador. */
  private unanswered = new Map<string, string>()
  private online = true
  private heard = false
  private blocked: Snapshot['blocked'] = null
  private volatile = false
  private serverCount: number | null = null
  private duplicates: Duplicate[] = []
  private lastFullAt = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private ticking: Promise<void> | null = null
  private fails = 0
  private sending = new Set<string>()
  private retryAt = new Map<string, { at: number; wait: number }>()
  private sendTimer: ReturnType<typeof setTimeout> | undefined
  private again = false
  private running = false
  private listeners = new Set<() => void>()
  private lateListeners = new Set<(scanId: string, r: Checked) => void>()
  private snap: Snapshot = { online: true, connecting: true, tickets: null, ready: false, syncedAt: null, pending: 0, count: null, duplicates: [], blocked: null, volatile: false }

  constructor(eventId: string, deps: Deps) {
    this.eventId = eventId
    this.deps = deps
  }

  // ---------------------------------------------------------------- Para la pantalla
  subscribe = (cb: () => void) => {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }
  getSnapshot = () => this.snap

  /** Una respuesta que llegó tarde y cambia lo que ya se mostró (era rojo o "no está" y en realidad entra). */
  onLate(cb: (scanId: string, r: Checked) => void) {
    this.lateListeners.add(cb)
    return () => void this.lateListeners.delete(cb)
  }

  private emit() {
    const mine = [...this.queue.values()].filter((q) => q.eventId === this.eventId).length
    this.snap = {
      online: this.online,
      connecting: this.online && !this.heard,
      tickets: this.list ? this.rows.size : null,
      ready: !!this.list && this.rows.size >= this.list.total,
      syncedAt: this.list?.syncedAt ?? null,
      pending: this.queue.size,
      count: this.serverCount === null ? (mine || null) : this.serverCount + mine,
      duplicates: this.duplicates,
      blocked: this.blocked,
      volatile: this.volatile,
    }
    this.listeners.forEach((cb) => cb())
  }

  dismissDuplicate(id: string) {
    this.duplicates = this.duplicates.filter((d) => d.id !== id)
    this.emit()
  }

  // ---------------------------------------------------------------- Arranque
  /** Levanta lo guardado en el celular (sirve aunque no haya internet) y empieza a actualizarse. */
  async start() {
    this.running = true
    try {
      const [list, queue] = await Promise.all([this.deps.store.loadList(this.eventId), this.deps.store.loadQueue()])
      for (const q of queue) this.queue.set(q.id, q)
      // Quedaron ingresos sin mandar: venía sin conexión. Se le da menos tiempo a la primera lectura.
      if (queue.length && !this.heard) this.fails = 1
      if (list && !this.list) {
        const { rows, ...meta } = list
        this.list = meta
        this.serverCount = list.count
        this.setRows(rows, true)
      }
      this.markQueued()
    } catch {
      this.volatile = true
    }
    this.emit()
    if (this.running) await this.tick()
  }

  stop() {
    this.running = false
    clearTimeout(this.timer)
    clearTimeout(this.sendTimer)
  }

  /** Actualizar ya mismo (volvió la señal, se volvió a abrir la app). */
  poke() {
    if (!this.running) return
    this.retryAt.clear()
    this.send()
    void this.tick()
  }

  /** El navegador avisó que se cortó la conexión: no hace falta esperar a que falle una lectura. */
  dropped() {
    this.fails = FAILS_TO_OFFLINE
    this.online = false
    this.emit()
  }

  private answered(ms: number) {
    this.heard = true
    if (ms > SLOW_MS) return
    this.fails = 0
    this.online = true
  }

  /** `sure`: el navegador dijo que no hay red (falla al instante), no que se demoró. */
  private unansweredOnce(sure = false) {
    this.fails = sure ? FAILS_TO_OFFLINE : this.fails + 1
    if (this.fails >= FAILS_TO_OFFLINE) this.online = false
  }

  // ---------------------------------------------------------------- Lista
  private setRows(rows: ListRow[], full: boolean) {
    if (full) {
      this.rows.clear()
      this.byHash.clear()
      this.oldHash.clear()
    }
    for (const r of rows) {
      const before = this.rows.get(r[0])
      if (before && before[1] !== r[1]) {
        this.byHash.delete(before[1])
        this.oldHash.set(before[1], r[0])
      }
      this.rows.set(r[0], r)
      this.byHash.set(r[1], r[0])
      r[10]?.forEach((h) => this.oldHash.set(h, r[0]))
    }
  }

  /** Los que entraron con la lista y todavía no se mandaron siguen usados, diga lo que diga la base. */
  private markQueued() {
    for (const q of this.queue.values()) if (q.eventId === this.eventId) this.markUsed(q.ticketId, q.at)
  }

  private markUsed(ticketId: string | null | undefined, at: string, scanId: string | null = null) {
    const r = ticketId ? this.rows.get(ticketId) : undefined
    if (!r || r[5] !== 'valido') return
    const next = [...r] as ListRow
    next[5] = 'usado'
    next[6] = at
    next[11] = scanId?.slice(0, 8) ?? null
    this.rows.set(r[0], next)
  }

  private serverNow() {
    return this.deps.now() + (this.list?.offset ?? 0)
  }

  private isLive() {
    if (!this.list) return true
    const now = this.serverNow()
    return now >= Date.parse(this.list.opensAt) && now <= Date.parse(this.list.closesAt)
  }

  /** Buscar por nombre en la lista del celular: al instante y sin conexión. */
  search(query: string, limit = 30): { rows: ListRow[]; more: boolean } {
    const words = fold(query).split(/\s+/).filter(Boolean)
    if (!words.length) return { rows: [], more: false }
    const found = [...this.rows.values()].filter((r) => {
      const name = fold(r[2] ?? '')
      return words.every((w) => name.includes(w))
    })
    found.sort((a, b) => Number(b[5] === 'valido') - Number(a[5] === 'valido') || (a[2] ?? '').localeCompare(b[2] ?? '', 'es') || (a[9] ?? 0) - (b[9] ?? 0))
    return { rows: found.slice(0, limit), more: found.length > limit }
  }

  // ---------------------------------------------------------------- Validar
  async check(method: ScanMethod, raw: string): Promise<Checked> {
    const value = raw.trim().slice(0, 300)
    const key = `${method === 'nfc' ? 'nfc' : 'qr'}:${value}`
    const scanId = this.unanswered.get(key) ?? this.deps.uuid()
    const args = { _event_id: this.eventId, _method: method, _value: value, _client_id: scanId, _device: this.deps.device }
    const canDecide = this.list !== null && method !== 'nfc'

    if (this.blocked === 'permiso') return this.fail(scanId, 'sin_permiso')
    // Ya entró por este celular y la base todavía no se enteró: preguntarle diría que es válido.
    if (canDecide && this.queue.size && (await this.isQueued(value))) return this.decide(scanId, method, value)

    // Sin conexión (o con la sesión vencida) y con la lista bajada: se decide en el momento.
    if (canDecide && (!this.online || this.blocked || !this.deps.onLine())) return this.decide(scanId, method, value)

    this.unanswered.set(key, scanId)
    const request = this.ask(args)
    let answer: Reply<DoorResult> | null = null
    try {
      answer = await this.within(request, !canDecide ? FIRST_TIMEOUT_MS : this.fails ? CUTOFF_SHAKY_MS : CUTOFF_MS)
    } catch (e) {
      this.unansweredOnce(!(e instanceof Timeout && e.slow))
    }

    if (answer?.data) {
      this.unanswered.delete(key)
      return this.accept(scanId, answer.data)
    }
    if (answer?.error) {
      if (isAuthError(answer.error)) this.block(answer.error)
      else if (!canDecide) {
        this.unanswered.delete(key)
        return this.fail(scanId, 'error')
      }
    }
    this.emit()
    if (!canDecide) return this.fail(scanId, this.blocked ? 'sin_sesion' : method === 'nfc' ? 'tarjeta_sin_conexion' : 'sin_conexion')

    const local = await this.decide(scanId, method, value)
    // Ya pasó: si vuelve a aparecer este QR es otra lectura, no un reintento de esta.
    if (local.result === 'permitido') this.unanswered.delete(key)
    // La respuesta de la base puede llegar igual, tarde. Si cambia lo que se mostró, se avisa.
    void request
      .then(({ data }) => {
        if (!data) return
        if (this.unanswered.get(key) === scanId) this.unanswered.delete(key)
        if (local.result !== 'permitido' && data.result === 'permitido') {
          const late = this.accept(scanId, data)
          this.lateListeners.forEach((cb) => cb(scanId, late))
        } else if (local.result === 'permitido' && data.result === 'permitido') {
          this.dequeue(scanId)
          this.setCount(data.count)
          this.emit()
        }
      })
      .catch(() => {})
    return local
  }

  /** Pregunta a la base y, si se demora, repite la misma pregunta: gana la primera respuesta. */
  private ask(args: Record<string, unknown>): Promise<Reply<DoorResult>> {
    return new Promise((resolve, reject) => {
      let open = 0
      let done = false
      const timers: ReturnType<typeof setTimeout>[] = []
      const go = () => {
        if (done) return
        open += 1
        const started = this.deps.now()
        this.call<DoorResult>('door_scan', args, SCAN_TIMEOUT_MS).then(
          (r) => {
            this.answered(this.deps.now() - started)
            if (done) return
            done = true
            timers.forEach(clearTimeout)
            resolve(r)
          },
          (e) => {
            open -= 1
            if (done || open > 0) return
            done = true
            timers.forEach(clearTimeout)
            reject(e)
          },
        )
      }
      go()
      for (const ms of HEDGE_MS) timers.push(setTimeout(go, ms))
    })
  }

  private async isQueued(value: string) {
    const id = value.startsWith('ticket:') ? value.slice(7) : this.byHash.get(await this.deps.hash(codeOf(value)))
    if (!id) return false
    for (const q of this.queue.values()) if (q.ticketId === id) return true
    return false
  }

  private accept(scanId: string, r: DoorResult): Checked {
    this.setCount(r.count)
    if (!r.test) {
      if (r.result === 'permitido') this.markUsed(r.ticket_id, new Date(this.serverNow()).toISOString())
      else if (r.reason === 'ya_usado') this.markUsed(r.ticket_id, r.previous_at ?? new Date(this.serverNow()).toISOString())
    }
    this.emit()
    return { ...r, scanId, offline: false }
  }

  private setCount(count: number | undefined) {
    if (typeof count === 'number') this.serverCount = count
  }

  private fail(scanId: string, reason: string): Checked {
    return { result: 'rechazado', reason, kind: null, holder: null, sector: null, previous_at: null, scanId, offline: true }
  }

  /** Decide con la lista del celular. Un ingreso queda guardado antes de mostrarlo. */
  private async decide(scanId: string, method: ScanMethod, value: string): Promise<Checked> {
    if (value.includes('/canje/')) return this.fail(scanId, 'es_canje')
    let id = value.startsWith('ticket:') ? value.slice(7) : undefined
    let hash = ''
    if (!id) {
      hash = await this.deps.hash(codeOf(value))
      id = this.byHash.get(hash)
    }
    const row = id ? this.rows.get(id) : undefined
    if (!row && !/\/qr\//.test(value) && !/^[\w-]{16,}$/.test(value) && !value.startsWith('ticket:')) return this.fail(scanId, 'no_registrado')
    if (!row) {
      const old = this.oldHash.get(hash)
      const now = old ? this.rows.get(old) : undefined
      return now ? { ...this.fail(scanId, 'transferido'), holder: now[2] } : this.fail(scanId, 'no_esta_en_la_lista')
    }
    const base: Checked = {
      result: 'rechazado', reason: null, kind: row[4], holder: row[2], sector: row[3], previous_at: null,
      rrpp: row[7], ticket_id: row[0], points: null, scanId, offline: true,
    }
    if (this.list?.status === 'cancelado') return { ...base, reason: 'evento_cancelado' }
    if (row[5] === 'anulado') return { ...base, reason: 'anulado' }
    // La base registró esta misma lectura y la respuesta se perdió: es su ingreso, no otro.
    if (row[5] === 'usado' && row[11] && scanId.startsWith(row[11])) return { ...base, result: 'permitido' }
    if (row[5] === 'usado') return { ...base, reason: 'ya_usado', previous_at: row[6] }
    if (!this.isLive()) return { ...base, result: 'permitido', test: true }

    const at = new Date(this.serverNow()).toISOString()
    // Se marca antes de guardar: dos lecturas seguidas del mismo QR no pueden pasar las dos.
    this.markUsed(row[0], at)
    const queued: QueuedScan = { id: scanId, eventId: this.eventId, ticketId: row[0], method, at, holder: row[2] }
    this.queue.set(scanId, queued)
    try {
      await this.deps.store.putQueue(queued)
      this.volatile = false
    } catch {
      this.volatile = true // sigue en memoria: se manda igual mientras no cierren la página
    }
    this.send()
    this.emit()
    return { ...base, result: 'permitido' }
  }

  /** Deshacer un ingreso marcado por error (hace falta conexión: lo tienen que saber todos los celulares). */
  async undo(scanId: string, ticketId: string | null | undefined): Promise<'ok' | 'sin_conexion' | 'fuera_de_plazo' | 'error'> {
    this.retryAt.delete(scanId)
    this.send()
    for (let i = 0; i < 20 && this.queue.has(scanId); i++) await new Promise((ok) => setTimeout(ok, 150))
    if (this.queue.has(scanId)) return 'sin_conexion'
    let r: Reply<{ undone?: boolean; count?: number }>
    try {
      r = await this.call('door_undo', { _client_id: scanId, _device: this.deps.device }, SYNC_TIMEOUT_MS)
    } catch {
      return 'sin_conexion'
    }
    if (r.error) return /fuera_de_plazo/.test(r.error.message ?? '') ? 'fuera_de_plazo' : isDefinitive(r.error) ? 'error' : 'sin_conexion'
    this.setCount(r.data?.count)
    const row = ticketId ? this.rows.get(ticketId) : undefined
    if (row) {
      const next = [...row] as ListRow
      next[5] = 'valido'
      next[6] = null
      next[11] = null
      this.rows.set(row[0], next)
    }
    this.emit()
    return 'ok'
  }

  // ---------------------------------------------------------------- Mandar lo pendiente
  private dequeue(id: string) {
    this.retryAt.delete(id)
    if (!this.queue.delete(id)) return
    void this.deps.store.dropQueue(id).catch(() => {})
  }

  /**
   * Manda los ingresos guardados, varios a la vez y cada uno con sus propios reintentos: uno que se
   * pierde no frena a los demás. Se llama al guardar uno nuevo, al volver la señal y en cada vuelta.
   */
  private send() {
    if (!this.running) return
    clearTimeout(this.sendTimer)
    const now = this.deps.now()
    const lanes = this.online ? SEND_LANES : 2 // sin conexión alcanza con ir probando
    let next = Infinity
    for (const q of this.queue.values()) {
      if (this.sending.size >= lanes) break
      if (this.sending.has(q.id)) continue
      const at = this.retryAt.get(q.id)?.at ?? 0
      if (at > now) next = Math.min(next, at)
      else void this.sendOne(q)
    }
    if (next < Infinity) this.sendTimer = setTimeout(() => this.send(), Math.max(50, next - now))
  }

  private async sendOne(q: QueuedScan) {
    this.sending.add(q.id)
    const started = this.deps.now()
    let ok = false
    try {
      const r = await this.call<DoorResult>(
        'door_scan',
        { _event_id: q.eventId, _method: q.method, _value: `ticket:${q.ticketId}`, _client_id: q.id, _device: this.deps.device, _offline: true, _at: q.at },
        SEND_TIMEOUT_MS,
      )
      if (r.data) {
        ok = true
        this.answered(this.deps.now() - started)
        this.sent(q, r.data)
      } else if (r.error && isAuthError(r.error)) this.block(r.error)
    } catch {
      /* no contestó: se reintenta */
    }
    this.sending.delete(q.id)
    if (!ok && this.queue.has(q.id)) {
      const wait = Math.min(RETRY_MAX_MS, (this.retryAt.get(q.id)?.wait ?? 200) * 2)
      this.retryAt.set(q.id, { at: this.deps.now() + wait, wait })
    }
    this.emit()
    this.send()
  }

  private sent(q: QueuedScan, r: DoorResult) {
    this.dequeue(q.id)
    if (q.eventId === this.eventId) this.setCount(r.count)
    const clash = r.reason === 'duplicado' || (r.result === 'rechazado' && r.reason !== 'deshecho')
    if (clash && !this.duplicates.some((d) => d.id === q.id)) {
      this.duplicates = [{ id: q.id, holder: r.holder ?? q.holder, at: q.at, previousAt: r.previous_at }, ...this.duplicates]
    }
  }

  // ---------------------------------------------------------------- Mantener la lista al día
  private tick(): Promise<void> {
    if (this.ticking) {
      this.again = true
      return this.ticking
    }
    clearTimeout(this.timer)
    this.ticking = this.doTick()
      .catch(() => {})
      .finally(() => {
        this.ticking = null
        if (!this.running) return
        const wait = this.again ? 300 : this.online ? POLL_ONLINE_MS : POLL_OFFLINE_MS
        this.again = false
        this.timer = setTimeout(() => void this.tick(), wait)
      })
    return this.ticking
  }

  private async doTick() {
    this.send()
    await this.sync()
  }

  private async sync(forceFull = false): Promise<void> {
    const before = this.list
    const full = forceFull || !before || this.deps.now() - this.lastFullAt > FULL_EVERY_MS
    const started = this.deps.now()
    // Los que todavía no se mandaron: aunque se manden mientras viaja esta respuesta, ya están usados.
    const queued = new Set([...this.queue.values()].map((q) => q.ticketId))
    let r: Reply<SyncReply>
    try {
      r = await this.call<SyncReply>(
        'door_sync',
        { _event_id: this.eventId, _since: full ? null : before!.cursor, _device: this.deps.device, _tickets: this.rows.size, _pending: this.queue.size },
        full ? FULL_SYNC_TIMEOUT_MS : SYNC_TIMEOUT_MS,
      )
    } catch (e) {
      this.unansweredOnce(!(e instanceof Timeout && e.slow))
      this.emit()
      return
    }
    if (r.error || !r.data) {
      if (r.error && isAuthError(r.error)) this.block(r.error)
      else this.unansweredOnce()
      this.emit()
      return
    }
    const took = this.deps.now() - started
    const d = r.data
    this.blocked = null
    // Bajar la lista completa tarda más y no dice nada de la velocidad de una validación.
    this.answered(full ? 0 : took)
    if (full) this.lastFullAt = this.deps.now()
    this.list = {
      eventId: this.eventId, cursor: d.cursor, total: d.total, status: d.status, opensAt: d.opens_at, closesAt: d.closes_at,
      offset: Date.parse(d.now) - (started + took / 2), syncedAt: this.deps.now(), count: d.count,
    }
    this.serverCount = d.count
    // Lo que se usó acá después de que la base armó esta respuesta no puede volver a figurar como válido.
    const mark = Date.parse(d.cursor) - 1500
    const keep = (x: ListRow | undefined) => !!x && x[5] === 'usado' && (queued.has(x[0]) || Date.parse(x[6] ?? '') > mark)
    const incoming = d.tickets.map((t) => {
      const mine = this.rows.get(t[0])
      return t[5] === 'valido' && mine && keep(mine) ? mine : t
    })
    this.setRows(incoming, full)
    this.markQueued()
    this.emit()
    if (full || d.tickets.length) {
      try {
        await this.deps.store.saveList({ ...this.list, rows: [...this.rows.values()] })
      } catch {
        this.volatile = true
      }
    }
    // Falta alguno (no debería pasar): se baja entera de nuevo.
    if (!full && this.rows.size !== d.total && this.deps.now() - this.lastFullAt > 15_000) await this.sync(true)
  }

  private block(e: RpcError) {
    this.blocked = /sin_permiso/.test(e.message ?? '') ? 'permiso' : 'sesion'
  }

  // ---------------------------------------------------------------- Red
  /** Llama a la base con un tope de tiempo que se cumple aunque la librería se quede renovando la sesión. */
  private call<T>(fn: string, args: Record<string, unknown>, ms: number): Promise<Reply<T>> {
    const ctrl = new AbortController()
    const request = this.deps.rpc(fn, args, ctrl.signal) as Promise<Reply<T>>
    return this.within(request, ms, () => ctrl.abort()).then((r) => {
      // Una falla de red llega como error sin código: se trata igual que no tener respuesta.
      if (r.error && !r.error.code && !isAuthError(r.error)) throw new Timeout(r.error.message ?? 'red')
      return r
    })
  }

  private within<T>(p: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => {
        onTimeout?.()
        reject(new Timeout('demora', true))
      }, ms)
      p.then(
        (v) => {
          clearTimeout(t)
          resolve(v)
        },
        (e) => {
          clearTimeout(t)
          reject(e)
        },
      )
    })
  }
}

/** Minúsculas y sin tildes, como busca la base. */
function fold(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}
