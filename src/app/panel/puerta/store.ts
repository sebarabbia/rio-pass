import type { Asked, QueuedScan, SavedList, Store } from './engine'

/**
 * Lo que la puerta guarda en el celular (IndexedDB): la lista de cada fecha y los ingresos que
 * faltan mandar. Sobrevive a cerrar la página, a quedarse sin batería y a no tener internet.
 */

const DB = 'rio-puerta'
const DEVICE_KEY = 'rioPass.puerta.celular'
const ASKED_KEY = 'rioPass.puerta.sinRespuesta'
const ASKED_KEEP_MS = 12 * 60 * 60 * 1000
const HUNG_MS = 3000 // en iPhone el almacenamiento a veces se cuelga sin avisar: se corta y se reabre
const KEEP_LISTS_MS = 3 * 24 * 60 * 60 * 1000 // las listas de fechas pasadas se borran solas

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    setTimeout(() => reject(new Error('sin respuesta')), HUNG_MS)
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('listas', { keyPath: 'eventId' })
      req.result.createObjectStore('pendientes', { keyPath: 'id' })
    }
    req.onsuccess = () => {
      const db = req.result
      // iPhone corta la conexión con la base cuando la app queda de fondo: se vuelve a abrir sola.
      db.onclose = () => (opening = null)
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('bloqueada'))
  }).catch((e) => {
    opening = null
    throw e
  })
  return opening
}

/** Hace la operación y espera a que quede escrita. Si la conexión estaba caída, reabre y prueba una vez más. */
async function run<T>(store: 'listas' | 'pendientes', mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const once = async () => {
    const db = await open()
    return new Promise<T>((resolve, reject) => {
      setTimeout(() => reject(new Error('sin respuesta')), HUNG_MS)
      const tx = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
      const req = op(tx.objectStore(store))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  }
  try {
    return await once()
  } catch {
    opening = null
    return once()
  }
}

export const doorStore: Store = {
  loadList: async (eventId) => (await run<SavedList | undefined>('listas', 'readonly', (s) => s.get(eventId))) ?? null,
  saveList: async (list) => void (await run('listas', 'readwrite', (s) => s.put(list))),
  loadQueue: () => run<QueuedScan[]>('pendientes', 'readonly', (s) => s.getAll()),
  putQueue: async (scan) => void (await run('pendientes', 'readwrite', (s) => s.put(scan))),
  dropQueue: async (id) => void (await run('pendientes', 'readwrite', (s) => s.delete(id))),
  // En localStorage porque se escribe en el acto: la página se puede recargar un instante después.
  asked: {
    load: (eventId) => readAsked()[eventId] ?? [],
    save(eventId, list) {
      try {
        const all = readAsked()
        if (list.length) all[eventId] = list
        else delete all[eventId]
        localStorage.setItem(ASKED_KEY, JSON.stringify(all))
      } catch {
        /* sin almacenamiento: queda en memoria */
      }
    },
  },
}

function readAsked(): Record<string, Asked[]> {
  try {
    const all = JSON.parse(localStorage.getItem(ASKED_KEY) ?? '{}') as Record<string, Asked[]>
    const from = Date.now() - ASKED_KEEP_MS
    return Object.fromEntries(Object.entries(all).map(([id, list]) => [id, list.filter((a) => a.at > from)] as const).filter(([, list]) => list.length))
  } catch {
    return {}
  }
}

/** Borra las listas de fechas que ya pasaron (tienen nombres de personas). */
export async function forgetOldLists() {
  try {
    const all = await run<SavedList[]>('listas', 'readonly', (s) => s.getAll())
    for (const l of all) if (Date.parse(l.closesAt) < Date.now() - KEEP_LISTS_MS) await run('listas', 'readwrite', (s) => s.delete(l.eventId))
  } catch {
    /* se intenta la próxima */
  }
}

/** Al salir de la cuenta no queda nada en el celular. */
export async function forgetEverything() {
  try {
    await run('listas', 'readwrite', (s) => s.clear())
  } catch {
    /* sin almacenamiento no hay nada que borrar */
  }
}

/** Identificador de este celular: siempre el mismo, para saber desde dónde entró cada persona. */
export function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return crypto.randomUUID()
  }
}

export async function sha256(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}
