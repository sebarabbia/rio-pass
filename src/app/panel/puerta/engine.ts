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

/** Un QR de la lista: [id, código cifrado, nombre, sector, tipo, estado, usado a las, rrpp, de quién, número en la compra, códigos viejos, lectura que lo usó, tipo de ticket]. */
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
  /** Para saber si llegó tarde (ver Fee). Falta en las listas guardadas antes de que existiera. */
  type?: string | null,
]

/** Un tipo de ticket con hora límite: desde `from`, el que llega paga `amount`. */
export type Fee = [type: string, from: string, amount: number]

export type DoorResult = {
  result: 'permitido' | 'rechazado'
  reason: string | null
  kind: string | null
  holder: string | null
  sector: string | null
  previous_at: string | null
  previous_by?: string | null
  /** Al apoyar una tarjeta: el pase de esa persona para esta fecha. */
  pass?: string | null
  /** Principio del identificador de la lectura que lo usó. */
  previous_scan?: string | null
  other_event?: string | null
  points?: number | null
  /** Llegó tarde: entra, pero hay que cobrarle esto. */
  late_fee?: number | null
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
  /** Código (cifrado) que se leyó: si era un QR viejo, la base no gasta la entrada de la otra persona. */
  hash?: string | null
}

/**
 * Un QR que pasó de más sin conexión. `old`: era el QR viejo de una entrada que se pasó a otra persona.
 * `gone`: esa entrada ya no existe en la base (la borraron). Sin hora anterior ni nada de eso: estaba anulada.
 */
export type Duplicate = { id: string; holder: string | null; at: string; previousAt: string | null; old?: boolean; gone?: boolean }

/** La base lo aprobó, pero la respuesta llegó cuando ya se estaba atendiendo a otra persona. */
export type Late = { id: string; result: Checked }

/** Una lectura que se mandó y todavía no tuvo respuesta. */
export type Asked = { key: string; id: string; at: number }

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
  fees?: Fee[]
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
  late?: Fee[]
}

export type RpcError = { code?: string; message?: string; status?: number }
export type Rpc = (fn: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ data: unknown; error: RpcError | null }>

export type Store = {
  loadList(eventId: string): Promise<SavedList | null>
  saveList(list: SavedList): Promise<void>
  loadQueue(): Promise<QueuedScan[]>
  putQueue(scan: QueuedScan): Promise<void>
  dropQueue(id: string): Promise<void>
  /** Las lecturas sin respuesta, por si la página se recarga en el medio. Se escribe en el acto (no puede esperar). */
  asked?: { load(eventId: string): Asked[]; save(eventId: string, list: Asked[]): void }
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
  /** Personas que se apartaron y ya pueden pasar. */
  late: Late[]
  /** Cuánto le falta al reloj de este celular para estar en hora (ms). */
  offset: number
  /** 'sesion': hay que ingresar de nuevo. 'permiso': la cuenta ya no es de la puerta. */
  blocked: 'sesion' | 'permiso' | null
  /** No se pudo guardar en el celular: no cerrar la página con ingresos sin mandar. */
  volatile: boolean
}

export const CUTOFF_MS = 1500 // lo máximo que espera una persona parada en la puerta
const LOOKUP_MS = 2500 // un QR que no está en la lista (recién comprado): vale la pena esperar un poco más a la base
const HEDGE_MS = [350, 800] // si no contestó en este tiempo, se vuelve a preguntar (la misma lectura)
const SCAN_TIMEOUT_MS = 10_000 // después de esto se deja de esperar la respuesta tardía
const FIRST_TIMEOUT_MS = 8000 // sin lista bajada no queda otra que esperar a la base
const SYNC_TIMEOUT_MS = 3000
const SEND_TIMEOUT_MS = 3000
const FAILS_TO_OFFLINE = 2 // una respuesta perdida no es un corte; dos seguidas, sí
const FULL_SYNC_TIMEOUT_MS = 20_000
const FULL_AGAIN_TIMEOUT_MS = 10_000 // con una lista ya bajada no vale la pena quedarse esperando la completa
const POLL_ONLINE_MS = 4000
const POLL_OFFLINE_MS = 2000
const FULL_EVERY_MS = 10 * 60_000
const SEND_LANES = 6
const RETRY_MAX_MS = 4000
const SEND_PAUSE_MS = 1000 // sin conexión, cada cuánto se prueba mandar lo pendiente
const LOAD_MS = 2000 // lo que se espera al almacenamiento del celular al abrir
const SAVE_MS = 400 // y al guardar un ingreso: el verde no puede quedar esperando al celular
const ASKED_MAX = 200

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

/** La base está ocupada o dos lecturas se cruzaron: vale lo mismo que no contestar, se pregunta de nuevo. */
function isBusy(e: RpcError) {
  return !isAuthError(e) && !isDefinitive(e)
}

export class DoorEngine {
  readonly eventId: string
  private readonly deps: Deps
  private rows = new Map<string, ListRow>()
  private byHash = new Map<string, string>()
  private oldHash = new Map<string, string>()
  private list: Omit<SavedList, 'rows'> | null = null
  private queue = new Map<string, QueuedScan>()
  /**
   * Lecturas que se mandaron y no tuvieron respuesta (o la tuvieron tarde y nadie la vio). Al volver a
   * leer ese QR se repite el mismo identificador. Si la base dice que ya se usó en una de estas, es la
   * misma persona: todavía no pasó.
   */
  private unanswered = new Map<string, Asked>()
  private late: Late[] = []
  private online = true
  private heard = false
  private blocked: Snapshot['blocked'] = null
  /** Ingresos que no se pudieron escribir en el celular: siguen en memoria y se reintenta. */
  private unsaved = new Set<string>()
  private saving = new Set<string>()
  private savingList = false
  private saveListAgain = false
  /** La base contestó la lista al menos una vez desde que se abrió. */
  private synced = false
  private fullFailed = false
  private serverCount: number | null = null
  private duplicates: Duplicate[] = []
  private lastFullAt = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private ticking: Promise<void> | null = null
  private fails = 0
  /**
   * Volvió la señal o se abrió la app: aunque figure sin conexión, la próxima lectura le pregunta a la
   * base. Las consultas de la lista que fallen mientras la señal termina de volver no lo cambian.
   */
  private hope = false
  /** Lo guardado en el celular que ya se pudo leer. */
  private listLoaded = false
  private queueLoaded = false
  private loading: Promise<unknown> | null = null
  private pauseUntil = 0
  private sending = new Set<string>()
  private retryAt = new Map<string, { at: number; wait: number }>()
  private sendTimer: ReturnType<typeof setTimeout> | undefined
  private again = false
  private running = false
  private listeners = new Set<() => void>()
  private lateListeners = new Set<(scanId: string, r: Checked) => boolean>()
  private snap: Snapshot = { online: true, connecting: true, tickets: null, ready: false, syncedAt: null, pending: 0, count: null, duplicates: [], late: [], offset: 0, blocked: null, volatile: false }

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

  /**
   * Una respuesta que llegó tarde y cambia lo que ya se mostró (era "no está en la lista" y en realidad
   * entra). Devuelve true si la pudo mostrar; si no, la persona queda en `late` hasta que pase.
   */
  onLate(cb: (scanId: string, r: Checked) => boolean) {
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
      late: this.late,
      offset: this.list?.offset ?? 0,
      blocked: this.blocked,
      volatile: this.unsaved.size > 0,
    }
    this.listeners.forEach((cb) => cb())
  }

  dismissDuplicate(id: string) {
    this.duplicates = this.duplicates.filter((d) => d.id !== id)
    this.emit()
  }

  /** La persona que se había apartado ya pasó: su QR no vuelve a dar verde. */
  dismissLate(id: string) {
    this.settleId(id)
    this.emit()
  }

  // ---------------------------------------------------------------- Arranque
  /** Levanta lo guardado en el celular (sirve aunque no haya internet) y empieza a actualizarse. */
  async start() {
    this.running = true
    for (const a of this.deps.store.asked?.load(this.eventId) ?? []) if (!this.unanswered.has(a.key)) this.unanswered.set(a.key, a)
    // Si el almacenamiento del celular no contesta, no se lo espera: se trabaja con la base y, si
    // aparece más tarde, se suma lo que tenía.
    await this.within(this.loadSaved(), LOAD_MS).catch(() => {})
    this.emit()
    if (this.running) await this.tick()
  }

  /** Lo que no se pudo leer se vuelve a pedir en cada vuelta: puede haber ingresos sin mandar. */
  private loadSaved(): Promise<unknown> {
    this.loading ??= Promise.allSettled([
      this.listLoaded ||
        this.deps.store.loadList(this.eventId).then((l) => {
          this.listLoaded = true
          this.useList(l)
        }),
      this.queueLoaded ||
        this.deps.store.loadQueue().then((q) => {
          this.queueLoaded = true
          this.useQueue(q)
        }),
    ]).then(() => {
      this.loading = null
    })
    return this.loading
  }

  private useList(list: SavedList | null) {
    if (!list || this.list) return
    const { rows, ...meta } = list
    this.list = meta
    this.serverCount = list.count
    this.setRows(rows, true)
    this.markQueued()
    this.emit()
  }

  private useQueue(queue: QueuedScan[]) {
    for (const q of queue) {
      if (!this.queue.has(q.id)) this.queue.set(q.id, q)
      this.settleId(q.id) // ya pasó, aunque la página se haya cerrado justo en ese momento
    }
    // Quedaron ingresos sin mandar: venía sin conexión. Con una sola lectura sin respuesta alcanza.
    if (queue.length && !this.heard && !this.fails) this.fails = 1
    this.markQueued()
    this.emit()
    if (queue.length) this.send()
  }

  /** Deja de actualizar la lista. Lo que falta mandar se sigue mandando: esa gente ya entró. */
  stop() {
    this.running = false
    clearTimeout(this.timer)
  }

  /** Actualizar ya mismo (volvió la señal, se volvió a abrir la app). */
  poke() {
    if (!this.running) return
    this.hope = true
    this.retryAt.clear()
    this.pauseUntil = 0
    this.send()
    void this.tick()
  }

  /** El navegador avisó que se cortó la conexión: no hace falta esperar a que falle una lectura. */
  dropped() {
    this.fails = FAILS_TO_OFFLINE
    this.hope = false
    this.online = false
    this.emit()
  }

  /** `ms`: cuánto tardó, o null si no dice nada de lo que tarda una validación. */
  private answered(ms: number | null) {
    this.heard = true
    // Más lento que esto no sirve para decidir con una persona esperando.
    if (ms !== null && ms > CUTOFF_MS) return
    this.fails = 0
    this.hope = false
    if (this.online) return
    this.online = true
    // Volvió: lo pendiente sale ya, sin esperar su turno de reintento.
    this.retryAt.clear()
    this.pauseUntil = 0
    this.send()
  }

  /** `sure`: fallaron en el momento todos los intentos, no es que se demoró. */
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
    for (const q of this.queue.values()) if (q.eventId === this.eventId && !this.isOld(q)) this.markUsed(q.ticketId, q.at)
  }

  /** Entró con el QR de antes de que la entrada se pasara a otra persona: la entrada sigue valiendo. */
  private isOld(q: QueuedScan) {
    return !!q.hash && !this.byHash.has(q.hash) && this.oldHash.get(q.hash) === q.ticketId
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

  private free(ticketId: string | null | undefined, status: TicketStatus = 'valido') {
    const r = ticketId ? this.rows.get(ticketId) : undefined
    if (!r) return
    const next = [...r] as ListRow
    next[5] = status
    next[6] = null
    next[11] = null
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

  /** Lo que tiene que pagar por llegar a esa hora, según la lista (igual que private.ticket_late_fee). */
  private lateFee(row: ListRow, at: string | null): number | null {
    const fee = row[12] ? this.list?.fees?.find(([type]) => type === row[12]) : undefined
    return fee && at && Date.parse(at) >= Date.parse(fee[1]) ? fee[2] : null
  }

  /** Buscar por nombre en la lista del celular: al instante y sin conexión. */
  search(query: string, limit = 30): { rows: ListRow[]; more: boolean } {
    const words = fold(query).split(/\s+/).filter(Boolean)
    if (!words.length) return { rows: [], more: false }
    const whole = words.join(' ')
    const found = [...this.rows.values()].flatMap((r) => {
      const name = fold(r[2] ?? '')
      if (!words.every((w) => name.includes(w))) return []
      // Primero quien se llama justo así, después los que empiezan igual ("ana": Ana antes que Mariana).
      const rank = name === whole ? 0 : words.every((w) => ` ${name}`.includes(` ${w}`)) ? 1 : 2
      return [{ row: this.asSeen(r), rank }]
    })
    found.sort(
      ({ row: a, rank: x }, { row: b, rank: y }) =>
        x - y || Number(b[5] === 'valido') - Number(a[5] === 'valido') || (a[2] ?? '').localeCompare(b[2] ?? '', 'es') || (a[9] ?? 0) - (b[9] ?? 0),
    )
    return { rows: found.slice(0, limit).map((f) => f.row), more: found.length > limit }
  }

  /** Una entrada de la lista por su identificador, como la ve este celular. */
  row(id: string): ListRow | null {
    const r = this.rows.get(id)
    return r ? this.asSeen(r) : null
  }

  /** Si figura usada por una lectura de este celular que nadie vio en verde, esa persona sigue afuera: puede entrar. */
  private asSeen(r: ListRow): ListRow {
    if (r[5] !== 'usado' || !this.lost(r[11])) return r
    const next = [...r] as ListRow
    next[5] = 'valido'
    next[6] = null
    return next
  }

  // ---------------------------------------------------------------- Lecturas sin respuesta
  private expect(key: string, id: string) {
    this.unanswered.delete(key)
    this.unanswered.set(key, { key, id, at: this.deps.now() })
    if (this.unanswered.size > ASKED_MAX) this.unanswered.delete(this.unanswered.keys().next().value!)
    this.deps.store.asked?.save(this.eventId, [...this.unanswered.values()])
  }

  private settle(key: string) {
    const a = this.unanswered.get(key)
    if (a) this.settleId(a.id)
  }

  /** Ya se resolvió. Se olvida de todas las formas en que se leyó (su QR, por nombre): si no, daría verde dos veces. */
  private settleId(id: string) {
    let found = false
    for (const [key, a] of this.unanswered) if (a.id === id) found = this.unanswered.delete(key)
    if (!found) return
    this.late = this.late.filter((l) => l.id !== id)
    this.deps.store.asked?.save(this.eventId, [...this.unanswered.values()])
  }

  /** La lectura sin respuesta de esta entrada, se haya leído su QR o elegido por nombre. */
  private askedFor(ticketId: string): Asked | undefined {
    for (const a of this.unanswered.values()) {
      if (a.key === `id:${ticketId}` || (a.key.startsWith('qr:') && this.byHash.get(a.key.slice(3)) === ticketId)) return a
    }
    return undefined
  }

  /** La lectura sin respuesta que empieza con este identificador. */
  private lost(prefix: string | null | undefined): Asked | undefined {
    if (!prefix) return undefined
    for (const a of this.unanswered.values()) if (a.id.startsWith(prefix)) return a
    return undefined
  }

  // ---------------------------------------------------------------- Validar
  async check(method: ScanMethod, raw: string): Promise<Checked> {
    const value = raw.trim().slice(0, 300)
    // El identificador de una entrada vale solo elegido de la lista: leído con la cámara, cualquiera lo arma.
    const chosen = method === 'manual' && value.startsWith('ticket:') ? value.slice(7) : null
    const hash = chosen ? null : await this.deps.hash(codeOf(value))
    const ticketId = chosen ?? this.byHash.get(hash!)
    const key = chosen ? `id:${chosen}` : `${method === 'nfc' ? 'nfc' : 'qr'}:${hash}`
    const read = { method, value, ticketId, hash, key }

    let asked = this.unanswered.get(key) ?? (ticketId ? (this.askedFor(ticketId) ?? this.lost(this.rows.get(ticketId)?.[11])) : undefined)
    let scanId = asked?.id ?? this.deps.uuid()
    const canDecide = this.list !== null && method !== 'nfc'

    if (this.blocked === 'permiso') return this.fail(scanId, 'sin_permiso')
    // Ya entró por este celular y la base todavía no se enteró: preguntarle diría que es válido.
    if (canDecide && ticketId && this.isQueued(ticketId)) return this.decide(scanId, read)

    // Sin conexión (o con la sesión vencida) y con la lista bajada: se decide en el momento.
    // (hay celulares que dicen "sin red" y andan: si la base viene contestando, se le pregunta igual)
    const cut = !this.deps.onLine() && (!this.heard || this.fails > 0)
    if (canDecide && ((!this.online && !this.hope) || this.blocked || cut)) return this.decide(scanId, read)
    // Una tarjeta no se puede decidir acá, pero tampoco puede tener la fila parada.
    const patience = !this.list ? FIRST_TIMEOUT_MS : canDecide || !this.online ? CUTOFF_MS : CUTOFF_MS + LOOKUP_MS

    let request: Promise<Reply<DoorResult>>
    let answer: Reply<DoorResult> | null = null
    let slow = false
    for (;;) {
      this.expect(key, scanId)
      request = this.ask({ _event_id: this.eventId, _method: method, _value: value, _client_id: scanId, _device: this.deps.device })
      try {
        answer = await this.within(request, patience)
      } catch (e) {
        slow = e instanceof Timeout && e.slow
        this.hope = false
        this.unansweredOnce(!slow)
      }
      // La base repitió un rechazo de antes (la respuesta se había perdido). Desde entonces pudieron
      // deshacer ese ingreso: se pregunta de nuevo, como una lectura nueva.
      if (asked && answer?.data?.repeated && answer.data.result === 'rechazado') {
        this.settleId(asked.id)
        asked = undefined
        scanId = this.deps.uuid()
        answer = null
        continue
      }
      break
    }

    if (answer?.data) return this.accept(key, scanId, answer.data)
    if (answer?.error) {
      if (isAuthError(answer.error)) this.block(answer.error)
      else if (!canDecide) {
        this.settle(key)
        return this.fail(scanId, 'error')
      }
    }
    this.emit()

    let local: Checked
    if (canDecide) {
      local = await this.decide(scanId, read)
      // No está en la lista: puede ser una compra de hace un minuto. La base es la única que sabe.
      if (local.reason === 'no_esta_en_la_lista' && slow) {
        const more = await this.within(request, LOOKUP_MS).catch(() => null)
        if (more?.data) return this.accept(key, scanId, more.data)
      }
      // Ya pasó: si vuelve a aparecer este QR es otra lectura, no un reintento de esta.
      if (local.result === 'permitido') this.settle(key)
    } else {
      local = this.fail(scanId, this.blocked ? 'sin_sesion' : method === 'nfc' ? 'tarjeta_sin_conexion' : 'sin_conexion')
    }
    // La respuesta de la base puede llegar igual, tarde. Si cambia lo que se mostró, se avisa.
    void request.then(({ data }) => data && this.lateReply(key, scanId, local, data)).catch(() => {})
    return local
  }

  private lateReply(key: string, scanId: string, local: Checked, data: DoorResult) {
    this.setCount(data.count)
    if (local.result === 'permitido') {
      if (data.result === 'permitido') this.dequeue(scanId)
    } else if (this.unanswered.get(key)?.id === scanId) {
      // (si no, ese QR se volvió a leer y ya se resolvió)
      if (data.result !== 'permitido' || data.test) this.settle(key)
      else {
        this.markUsed(data.ticket_id, new Date(this.serverNow()).toISOString(), scanId)
        const result: Checked = { ...data, scanId, offline: false }
        const shown = [...this.lateListeners].some((cb) => cb(scanId, result))
        // Si no se mostró, sigue anotada: al volver a leer su QR en este celular da verde.
        if (shown) this.settle(key)
        else this.late = [{ id: scanId, result }, ...this.late.filter((l) => l.id !== scanId)]
      }
    }
    this.emit()
  }

  /**
   * Pregunta a la base y, si se demora, repite la misma pregunta: gana la primera respuesta. Una falla
   * en el momento (se acaba de desbloquear, pasó del wifi a los datos, la base estaba ocupada) no es un
   * corte: recién se da por perdida cuando fallaron todos los intentos.
   */
  private ask(args: Record<string, unknown>): Promise<Reply<DoorResult>> {
    return new Promise((resolve, reject) => {
      let open = 0
      let tries = 0
      let done = false
      const timers: ReturnType<typeof setTimeout>[] = []
      const failed = (e: unknown) => {
        open -= 1
        if (done || open > 0 || tries <= HEDGE_MS.length) return
        done = true
        reject(e)
      }
      const go = () => {
        if (done) return
        open += 1
        tries += 1
        const started = this.deps.now()
        this.call<DoorResult>('door_scan', args, SCAN_TIMEOUT_MS).then((r) => {
          if (r.error && isBusy(r.error)) return failed(new Timeout(r.error.message ?? 'ocupada'))
          this.answered(this.deps.now() - started)
          if (done) return
          done = true
          timers.forEach(clearTimeout)
          resolve(r)
        }, failed)
      }
      go()
      for (const ms of HEDGE_MS) timers.push(setTimeout(go, ms))
    })
  }

  private isQueued(ticketId: string) {
    for (const q of this.queue.values()) if (q.ticketId === ticketId && !this.isOld(q)) return true
    return false
  }

  /** El pase de RRPP de esta persona está esperando para mandarse. */
  private passQueued(pass: string | null | undefined) {
    for (const q of this.queue.values()) if (q.ticketId === pass) return true
    return false
  }

  private accept(key: string, scanId: string, r: DoorResult): Checked {
    this.setCount(r.count)
    // "Ya usado", pero por una lectura de este mismo celular que nunca se vio en verde: es la misma persona.
    const mine = r.result === 'rechazado' && (r.reason === 'ya_usado' || r.reason === 'ya_ingreso') ? this.lost(r.previous_scan) : undefined
    // La tarjeta quedó sin respuesta y la persona ya pasó con su pase, que todavía no se mandó.
    if (key.startsWith('nfc:') && r.repeated && r.result === 'permitido' && this.passQueued(r.pass)) {
      this.emit()
      return { ...r, result: 'rechazado', reason: 'ya_ingreso', scanId, offline: false }
    }
    this.settle(key)
    if (mine) {
      this.settle(mine.key)
      this.markUsed(r.ticket_id, r.previous_at ?? new Date(this.serverNow()).toISOString())
      this.emit()
      // Si fue con su tarjeta, no hay una entrada para deshacer.
      return { ...r, result: 'permitido', reason: null, previous_at: null, previous_by: null, ticket_id: r.reason === 'ya_usado' ? r.ticket_id : null, scanId: mine.id, offline: false }
    }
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
  private async decide(scanId: string, read: { method: ScanMethod; value: string; ticketId: string | undefined; hash: string | null; key: string }): Promise<Checked> {
    const { method, value, ticketId, hash } = read
    if (value.includes('/canje/')) return this.fail(scanId, 'es_canje')
    const row = ticketId ? this.rows.get(ticketId) : undefined
    if (!row) {
      const old = hash ? this.oldHash.get(hash) : undefined
      const now = old ? this.rows.get(old) : undefined
      if (now) return { ...this.fail(scanId, 'transferido'), holder: now[2] }
      const looksLikeOurs = hash === null || /\/qr\//.test(value) || /^[\w-]{16,}$/.test(value)
      return this.fail(scanId, looksLikeOurs ? 'no_esta_en_la_lista' : 'no_registrado')
    }
    const base: Checked = {
      result: 'rechazado', reason: null, kind: row[4], holder: row[2], sector: row[3], previous_at: null,
      rrpp: row[7], ticket_id: row[0], points: null, scanId, offline: true,
    }
    if (this.list?.status === 'cancelado') return { ...base, reason: 'evento_cancelado' }
    if (row[5] === 'anulado') return { ...base, reason: 'anulado' }
    // La base registró esta misma lectura y la respuesta se perdió: es su ingreso, no otro.
    const mine = row[5] === 'usado' ? this.lost(row[11]) : undefined
    if (mine) {
      this.settle(mine.key)
      this.settle(read.key)
      return { ...base, result: 'permitido', late_fee: this.lateFee(row, row[6]), scanId: mine.id }
    }
    if (row[5] === 'usado') return { ...base, reason: 'ya_usado', previous_at: row[6] }
    if (!this.isLive()) return { ...base, result: 'permitido', test: true }

    const at = new Date(this.serverNow()).toISOString()
    // Se marca antes de guardar: dos lecturas seguidas del mismo QR no pueden pasar las dos.
    this.markUsed(row[0], at)
    // (por nombre también va el código que tenía la lista: si la entrada ya es de otra persona, la base se da cuenta)
    const queued: QueuedScan = { id: scanId, eventId: this.eventId, ticketId: row[0], method, at, holder: row[2], hash: hash ?? row[1] }
    this.queue.set(scanId, queued)
    await this.save(queued)
    this.settle(read.key)
    this.settleId(scanId) // (pudo quedar anotada con su QR y entrar por nombre)
    this.send()
    this.emit()
    return { ...base, result: 'permitido', late_fee: this.lateFee(row, at) }
  }

  /** Escribe un ingreso en el celular. Si no puede (o se cuelga), queda en memoria y se vuelve a intentar. */
  private async save(q: QueuedScan) {
    if (this.saving.has(q.id)) return
    this.saving.add(q.id)
    const write = this.deps.store
      .putQueue(q)
      .then(() => {
        this.unsaved.delete(q.id)
        if (!this.queue.has(q.id)) void this.deps.store.dropQueue(q.id).catch(() => {}) // ya se mandó
      })
      .finally(() => this.saving.delete(q.id))
    await this.within(write, SAVE_MS).catch(() => {
      if (this.queue.has(q.id)) this.unsaved.add(q.id)
    })
  }

  /** Deshacer un ingreso marcado por error (hace falta conexión: lo tienen que saber todos los celulares). */
  async undo(scanId: string, ticketId: string | null | undefined): Promise<'ok' | 'sin_conexion' | 'fuera_de_plazo' | 'ya_se_deshizo' | 'error'> {
    this.retryAt.delete(scanId)
    this.pauseUntil = 0
    this.send()
    for (let i = 0; i < 20 && this.queue.has(scanId); i++) await new Promise((ok) => setTimeout(ok, 150))
    if (this.queue.has(scanId)) return 'sin_conexion'
    let r: Reply<{ undone?: boolean; count?: number; ticket?: TicketStatus }>
    try {
      r = await this.call('door_undo', { _client_id: scanId, _device: this.deps.device }, SYNC_TIMEOUT_MS)
    } catch {
      return 'sin_conexion'
    }
    if (r.error) {
      const known = (['fuera_de_plazo', 'ya_se_deshizo'] as const).find((m) => r.error!.message?.includes(m))
      return known ?? (isDefinitive(r.error) ? 'error' : 'sin_conexion')
    }
    this.setCount(r.data?.count)
    // Sigue usada si otra persona ya había entrado con ese QR por un celular sin conexión.
    if (r.data?.ticket !== 'usado') this.free(ticketId, r.data?.ticket)
    this.emit()
    return 'ok'
  }

  // ---------------------------------------------------------------- Mandar lo pendiente
  private dequeue(id: string) {
    this.retryAt.delete(id)
    this.unsaved.delete(id)
    if (!this.queue.delete(id)) return
    void this.deps.store.dropQueue(id).catch(() => {})
  }

  /**
   * Manda los ingresos guardados, varios a la vez y cada uno con sus propios reintentos: uno que se
   * pierde no frena a los demás. Se llama al guardar uno nuevo, al volver la señal y en cada vuelta.
   */
  private send() {
    clearTimeout(this.sendTimer)
    const now = this.deps.now()
    const rest = this.pauseUntil - now
    if (!this.online && rest > 0 && rest <= SEND_PAUSE_MS) {
      this.sendTimer = setTimeout(() => this.send(), rest)
      return
    }
    const lanes = this.online ? SEND_LANES : 2 // sin conexión alcanza con ir probando
    let next = Infinity
    for (const q of this.queue.values()) {
      if (this.sending.size >= lanes) break
      if (this.sending.has(q.id)) continue
      const at = this.retryAt.get(q.id)?.at ?? 0
      // (si le corrigieron la hora al celular, un reintento puede quedar para dentro de una hora: se ignora)
      if (at > now && at - now <= RETRY_MAX_MS) next = Math.min(next, at)
      else void this.sendOne(q)
    }
    if (next < Infinity) this.sendTimer = setTimeout(() => this.send(), Math.max(50, next - now))
  }

  private async sendOne(q: QueuedScan) {
    this.sending.add(q.id)
    const started = this.deps.now()
    const blocked = this.blocked
    let ok = false
    try {
      const r = await this.call<DoorResult>(
        'door_scan',
        { _event_id: q.eventId, _method: q.method, _value: `ticket:${q.ticketId}`, _client_id: q.id, _device: this.deps.device, _offline: true, _at: q.at, _code_hash: q.hash ?? null },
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
      // Con cientos de ingresos guardados, probar uno atrás del otro solo gasta batería.
      if (!this.online) this.pauseUntil = this.deps.now() + SEND_PAUSE_MS
    }
    if (ok || blocked !== this.blocked) this.emit()
    this.send()
  }

  private sent(q: QueuedScan, r: DoorResult) {
    this.dequeue(q.id)
    if (q.eventId === this.eventId) this.setCount(r.count)
    const old = r.reason === 'qr_viejo'
    // (con hora anterior, la persona que ahora tiene la entrada ya había pasado: sigue usada)
    if (old && !r.previous_at && q.eventId === this.eventId && this.rows.get(q.ticketId)?.[11] === null) this.free(q.ticketId)
    // "Ya había entrado con su tarjeta", pero esa lectura fue de este celular y nadie vio el verde: es la misma persona.
    const mine = this.lost(r.previous_scan)
    if (mine) this.settle(mine.key)
    const clash = old || (r.reason === 'duplicado' && !mine) || (r.result === 'rechazado' && r.reason !== 'deshecho')
    if (clash && !this.duplicates.some((d) => d.id === q.id)) {
      this.duplicates = [{ id: q.id, holder: old ? q.holder : (r.holder ?? q.holder), at: q.at, previousAt: r.previous_at, old, gone: r.reason === 'no_registrado' }, ...this.duplicates]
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
        const wait = this.again ? 300 : this.online && !this.fails ? POLL_ONLINE_MS : POLL_OFFLINE_MS
        this.again = false
        this.timer = setTimeout(() => void this.tick(), wait)
      })
    return this.ticking
  }

  private async doTick() {
    if (!this.listLoaded || !this.queueLoaded) void this.loadSaved()
    for (const id of this.unsaved) {
      const q = this.queue.get(id)
      if (q) void this.save(q).then(() => this.emit())
    }
    this.send()
    await this.sync()
  }

  private async sync(forceFull = false): Promise<void> {
    const before = this.list
    // Con una lista guardada, primero los cambios (pesan poco y llegan aunque haya poca señal) y después la completa.
    const full = forceFull || !before || (this.synced && Math.abs(this.deps.now() - this.lastFullAt) > FULL_EVERY_MS)
    const started = this.deps.now()
    // Los que todavía no se mandaron: aunque se manden mientras viaja esta respuesta, ya están usados.
    const queued = new Set([...this.queue.values()].map((q) => q.ticketId))
    let r: Reply<SyncReply>
    try {
      r = await this.call<SyncReply>(
        'door_sync',
        { _event_id: this.eventId, _since: full ? null : before!.cursor, _device: this.deps.device, _tickets: this.rows.size, _pending: this.queue.size },
        !full ? SYNC_TIMEOUT_MS : before ? FULL_AGAIN_TIMEOUT_MS : FULL_SYNC_TIMEOUT_MS,
      )
    } catch (e) {
      const slow = e instanceof Timeout && e.slow
      if (full && before && slow) {
        // La completa no llegó a bajar con esta señal: se sigue con los cambios y se prueba más adelante.
        this.lastFullAt = this.deps.now()
        this.fullFailed = true
      } else this.unansweredOnce()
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
    this.answered(full ? null : took)
    this.synced = true
    if (full) {
      this.lastFullAt = this.deps.now()
      this.fullFailed = false
    }
    this.list = {
      eventId: this.eventId, cursor: d.cursor, total: d.total, status: d.status, opensAt: d.opens_at, closesAt: d.closes_at,
      offset: Date.parse(d.now) - (started + took / 2), syncedAt: this.deps.now(), count: d.count, fees: d.late ?? [],
    }
    this.serverCount = d.count
    // Lo que se usó acá después de que la base armó esta respuesta no puede volver a figurar como válido.
    const mark = Date.parse(d.cursor) - 1500
    const keep = (x: ListRow | undefined) => !!x && x[5] === 'usado' && (queued.has(x[0]) || Date.parse(x[6] ?? '') > mark)
    const incoming = d.tickets.map((t) => {
      const mine = this.rows.get(t[0])
      // (con otro código es que la entrada se pasó: vale lo que diga la base)
      if (t[5] !== 'valido' || !mine || mine[1] !== t[1] || !keep(mine)) return t
      const next = [...t] as ListRow
      next[5] = mine[5]
      next[6] = mine[6]
      next[11] = mine[11]
      return next
    })
    this.setRows(incoming, full)
    this.markQueued()
    this.emit()
    if (full || d.tickets.length || JSON.stringify(before?.fees ?? []) !== JSON.stringify(d.late ?? [])) this.saveList()
    // Falta alguno (no debería pasar): se baja entera de nuevo.
    if (!full && this.rows.size !== d.total && Math.abs(this.deps.now() - this.lastFullAt) > (this.fullFailed ? 60_000 : 15_000)) await this.sync(true)
  }

  /** Guarda la lista en el celular, de a una vez y sin esperar: si el almacenamiento se cuelga, la puerta sigue. */
  private saveList() {
    if (!this.list) return
    if (this.savingList) {
      this.saveListAgain = true
      return
    }
    this.savingList = true
    void this.within(this.deps.store.saveList({ ...this.list, rows: [...this.rows.values()] }), 5000)
      .catch(() => {})
      .finally(() => {
        this.savingList = false
        if (!this.saveListAgain) return
        this.saveListAgain = false
        this.saveList()
      })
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
