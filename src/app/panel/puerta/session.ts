import { combineChunks, createBrowserClient, parseCookieHeader, stringFromBase64URL } from '@supabase/ssr'
import type { Database } from '@/lib/database.types'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase/config'
import { fromPostgrest, type RpcError } from './engine'

/**
 * La sesión de la puerta y las llamadas a la base.
 *
 * La librería de Supabase renueva la sesión antes de cada llamada cuando está por vencer: con mala
 * señal eso deja a la puerta esperando, y si falla no vuelve a probar por un minuto aunque la señal
 * ya haya vuelto. Acá es al revés: se llama siempre con la sesión que hay, y se renueva de fondo
 * mucho antes de que venza (o en el momento, si la base avisa que venció).
 */

type Saved = { access_token: string; refresh_token: string; expires_at?: number; expires_in?: number }
type Held = { token: string; renewAt: number }
/** 'gone': hay que ingresar de nuevo. 'later': no hubo respuesta, se prueba otra vez en un rato. */
type Renewed = 'ok' | 'gone' | 'later'

const COOKIE = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`
const RENEW_REQUEST_MS = 6000
const RENEW_TOTAL_MS = 8000
const RENEW_AGAIN_MS = 10_000

/** Lee la sesión guardada por el ingreso, sin renovarla ni salir a la red. */
async function readSaved(): Promise<Saved | null> {
  try {
    const cookies = new Map(parseCookieHeader(document.cookie).map((c) => [c.name, c.value]))
    const raw = await combineChunks(COOKIE, (name) => cookies.get(name))
    if (!raw) return null
    const saved = JSON.parse(raw.startsWith('base64-') ? stringFromBase64URL(raw.slice(7)) : raw) as Saved
    return saved.access_token && saved.refresh_token ? saved : null
  } catch {
    return null
  }
}

class DoorSession {
  private held: Held | null = null
  private renewing: Promise<Renewed> | null = null

  /** Al abrir la puerta: pudo haber ingresado otra persona en este celular. */
  reset() {
    this.held = null
  }

  /** Llama a una función de la base. Tira un error si no hubo respuesta. */
  async rpc(fn: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ data: unknown; error: RpcError | null }> {
    let held = this.held ?? this.hold(await readSaved(), false)
    if (!held) return { data: null, error: { status: 401, code: 'sin_sesion', message: 'sin_sesion' } }
    let r = await post(fn, args, held.token, signal)
    // (dos veces: la primera puede tomar una sesión que renovó otra pestaña y que también venció)
    for (let i = 0; i < 2 && r.status === 401; i++) {
      const how = await this.renew(held.token)
      // Con la señal cortada en el medio no se sabe si la sesión sirve: es "no contestó", no "vencida".
      if (how === 'later') throw new Error('red')
      if (how === 'gone' || !this.held) break
      held = this.held
      r = await post(fn, args, held.token, signal)
    }
    if (this.held && Date.now() >= this.held.renewAt) void this.renew()
    return fromPostgrest(r)
  }

  private hold(saved: Saved | null, fresh: boolean): Held | null {
    if (!saved) return (this.held = null)
    const ttl = (saved.expires_in ?? 3600) * 1000
    // Recién renovada dura `ttl` desde ahora, aunque el reloj del celular esté mal.
    const left = fresh || !saved.expires_at ? ttl : saved.expires_at * 1000 - Date.now()
    return (this.held = { token: saved.access_token, renewAt: Date.now() + Math.max(0, left - ttl / 2) })
  }

  /** Una sola renovación a la vez. `bad`: la sesión que la base acaba de rechazar. */
  private renew(bad?: string): Promise<Renewed> {
    this.renewing ??= this.doRenew(bad)
      .catch((): Renewed => 'later')
      .then((how) => {
        this.renewing = null
        if (how !== 'ok' && this.held) this.held.renewAt = Date.now() + (how === 'gone' ? 6 : 1) * RENEW_AGAIN_MS
        return how
      })
    return this.renewing
  }

  private async doRenew(bad?: string): Promise<Renewed> {
    const saved = await readSaved()
    if (!saved) return 'gone'
    // Ya la renovó otra pestaña, o ingresaron de nuevo.
    if (saved.access_token !== (bad ?? this.held?.token)) return this.hold(saved, false) ? 'ok' : 'gone'

    let over = false
    // Un cliente nuevo cada vez: uno que ya falló no vuelve a probar por un minuto.
    const client = createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      isSingleton: false,
      auth: { autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input, init) => {
          if (over) throw new TypeError('demora')
          const ctrl = new AbortController()
          setTimeout(() => ctrl.abort(), RENEW_REQUEST_MS)
          const res = await fetch(input, { ...init, signal: ctrl.signal })
          // Una base ocupada no es una sesión inválida: que no la borre.
          if (res.status === 429 || res.status >= 500) throw new TypeError(`estado ${res.status}`)
          return res
        },
      },
    })
    try {
      const expired = (saved.expires_at ?? 0) * 1000 - Date.now() < 90_000
      // Si para el reloj del celular ya venció, pedir la sesión la renueva; si no, se la renueva a propósito.
      const job = expired ? client.auth.getSession() : client.auth.refreshSession()
      const r = await Promise.race([job, new Promise<null>((ok) => setTimeout(() => ok(null), RENEW_TOTAL_MS))])
      if (!r) return 'later'
      const now = await readSaved()
      if (now && now.access_token !== saved.access_token) return this.hold(now, true) ? 'ok' : 'gone'
      const status = r.error?.status ?? 0
      return status >= 400 && status < 500 ? 'gone' : 'later'
    } finally {
      over = true
      void client.auth.dispose()
    }
  }
}

async function post(fn: string, args: Record<string, unknown>, token: string, signal: AbortSignal) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
    signal,
    cache: 'no-store',
  })
  const text = await res.text()
  // Si no es JSON no contestó la base: es, por ejemplo, la página de ingreso de un wifi público.
  const body = text ? JSON.parse(text) : null
  return res.ok ? { data: body as unknown, error: null, status: res.status } : { data: null, error: { code: body?.code, message: body?.message ?? '' }, status: res.status }
}

export const doorSession = new DoorSession()

/** Una llamada suelta con tope de tiempo. Null si no hubo respuesta o la base dio un error. */
export async function askDoor<T>(fn: string, args: Record<string, unknown>, ms: number, signal?: AbortSignal): Promise<T | null> {
  const ctrl = new AbortController()
  signal?.addEventListener('abort', () => ctrl.abort())
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const late = new Promise<null>((ok) => {
      timer = setTimeout(() => {
        ctrl.abort()
        ok(null)
      }, ms)
    })
    const r = await Promise.race([doorSession.rpc(fn, args, ctrl.signal), late])
    return r && !r.error ? (r.data as T) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
