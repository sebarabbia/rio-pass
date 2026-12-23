/*
 * Rio Pass sin internet. Hace dos cosas y nada más:
 *   1. /panel/puerta: si no hay conexión (o el servidor no anda), abre la última copia guardada.
 *   2. /qr/<código>: lo mismo con el QR de una entrada que ya se abrió una vez en este celular.
 * Los archivos de la web (/_next/static, íconos, lector de QR) no cambian nunca con el mismo
 * nombre, así que se sirven guardados. Todo lo demás pasa de largo, sin tocarlo.
 *
 * Una página se guarda recién cuando están guardados todos los archivos que nombra. Así, si se
 * publica una versión nueva y la señal se corta en el medio, queda la anterior, que anda.
 */
const FILES = 'rio-archivos-v1'
const PAGES = 'rio-paginas-v1'
const DOOR = '/panel/puerta'
const MAX_FILES = 400
const MAX_QR = 30
const WAIT_MS = 3000
const HUNG_MS = 1500
const FRESH_MS = 60_000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

const isFile = (url) => url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/lector/') || url.pathname.startsWith('/icons/')
/** Qué tiene que tener la página para guardarla: así nunca queda guardado un error o el ingreso. */
const markOf = (path) => (path === DOOR ? 'data-puerta' : /^\/qr\/[\w-]+$/.test(path) ? 'data-entrada' : null)

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isFile(url)) e.respondWith(file(request))
  else if (request.mode !== 'navigate') return
  else if (markOf(url.pathname)) e.respondWith(page(e, url.pathname))
  // La puerta instalada con la dirección vieja: sin internet no hay quién la redirija.
  else if (url.pathname === '/puerta') e.respondWith(Response.redirect(DOOR, 302))
})

/**
 * Si el almacenamiento del celular falla (sin espacio, dañado, colgado), la web tiene que andar igual:
 * pasado un tiempo se sigue sin él. Pero si después resulta que no hay internet, se lo espera.
 */
const after = (ms, value) => new Promise((ok) => setTimeout(() => ok(value), ms))
const soon = (p, otherwise) => Promise.race([p.catch(() => otherwise), after(HUNG_MS, otherwise)])
const open = (name) => soon(caches.open(name), null)
const find = async (cache, key) => (cache ? soon(cache.match(key, { ignoreVary: true }), undefined) : undefined)
const stored = (name, key) => caches.open(name).then((c) => c.match(key, { ignoreVary: true }))

async function file(request) {
  const cache = await open(FILES)
  const saved = await find(cache, request)
  if (saved) return saved
  const res = await fetch(request).catch(async (err) => {
    const late = await stored(FILES, request).catch(() => null)
    if (late) return late
    throw err
  })
  if (cache && res.ok && res.type === 'basic') cache.put(request, res.clone()).then(() => tidy(cache)).catch(() => {})
  return res
}

async function trim(cache, max, only) {
  const keys = (await cache.keys()).filter(only)
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k)
}

/** Saca los archivos más viejos, menos los que nombra alguna página guardada (o la que se está por guardar). */
async function tidy(cache, need = []) {
  const keys = await cache.keys()
  if (keys.length <= MAX_FILES) return
  const used = new Set(need)
  const pages = await caches.open(PAGES)
  for (const k of await pages.keys()) for (const f of filesIn(await (await pages.match(k)).text())) used.add(f)
  const old = keys.filter((k) => !used.has(k.url) && !used.has(k.url.slice(self.location.origin.length)))
  for (const k of old.slice(0, keys.length - MAX_FILES)) await cache.delete(k)
}

/** Los archivos que nombra una página (menos los de navegadores viejos). */
const filesIn = (html) => [...new Set(html.replace(/<script[^>]*\snomodule[^>]*>/gi, '').match(/\/(?:_next\/static|lector)\/[^"'\\\s<>)]+/g) ?? [])]

/** Baja los que falten. 0: alguno no se pudo bajar. 1: están, pero no se pudieron guardar. 2: están guardados. */
async function bring(files) {
  const cache = await open(FILES)
  const all = await Promise.all(
    files.map(async (u) => {
      if (await find(cache, u)) return 2
      try {
        const res = await fetch(u)
        if (!res.ok) return 0
        const body = await res.blob() // entero: a medio bajar no sirve
        return cache ? await cache.put(u, new Response(body, { headers: { 'content-type': res.headers.get('content-type') ?? '' } })).then(() => 2, () => 1) : 1
      } catch {
        return 0
      }
    }),
  )
  if (cache) await tidy(cache, files).catch(() => {})
  return Math.min(2, ...all)
}

/** Lee la página entera. 'si': es la que tiene que ser. 'no-existe': ese QR ya no es de nadie. Null: cualquier otra cosa. */
async function read(path, res) {
  if (!res.ok || res.redirected || res.type !== 'basic') return null
  const html = await res.text()
  if (!html.includes('</html>')) return null
  if (html.includes(markOf(path))) return { html, kind: 'si' }
  return path !== DOOR && html.includes('data-sin-entrada') ? { html, kind: 'no-existe' } : null
}

/** Guarda la página si llegó bien. Devuelve si se puede mostrar y si quedó guardada. */
async function save(path, res) {
  const got = await read(path, res)
  if (!got) return { show: false, kept: false }
  const pages = await open(PAGES)
  if (got.kind === 'no-existe') {
    await pages?.delete(path).catch(() => {})
    return { show: true, kept: true }
  }
  const files = await bring(filesIn(got.html))
  if (files < 2 || !pages) return { show: files > 0, kept: false }
  try {
    await pages.put(path, new Response(got.html, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-guardada': String(Date.now()) } }))
    await trim(pages, MAX_QR, (r) => new URL(r.url).pathname.startsWith('/qr/'))
    return { show: true, kept: true }
  } catch {
    return { show: true, kept: false } // sin espacio: se muestra igual y queda la copia anterior
  }
}

async function page(e, path) {
  const network = fetch(e.request)
  network.catch(() => {})
  const kept = stored(PAGES, path).catch(() => undefined)
  const saved = await soon(kept, undefined)
  if (!saved) {
    // No hay copia, o el celular tarda en leerla: sirve igual si no hay internet o la web no contesta.
    const down = network.then(() => new Promise(() => {}), () => {})
    const late = Promise.race([down, after(WAIT_MS)]).then(() => kept).then((copy) => copy ?? Promise.reject(new Error('sin copia')))
    const res = await Promise.any([network, late]).catch(() => network)
    e.waitUntil(save(path, res.clone()).catch(() => {}))
    return res
  }
  // Se revisa entera antes de mostrarla. Si vino un error, manda a ingresar de nuevo, se cortó a la
  // mitad o tarda demasiado, se abre la guardada: la puerta sigue validando y el QR se ve.
  const fresh = network.then(async (res) => ((await save(path, res.clone())).show ? res : null)).catch(() => null)
  e.waitUntil(fresh)
  return (await Promise.race([fresh, after(WAIT_MS, null)])) ?? saved
}

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'guardar') return
  const { page: path, files } = e.data
  e.waitUntil(
    (async () => {
      let ok = (await bring(files)) === 2
      if (markOf(path)) {
        // Si se acaba de guardar al abrirla, no se pide otra vez.
        const saved = await find(await open(PAGES), path)
        const recent = saved && Date.now() - Number(saved.headers.get('x-guardada')) < FRESH_MS
        if (!recent) ok = (await save(path, await fetch(path, { credentials: 'same-origin' }))).kept && ok
      }
      e.ports[0]?.postMessage({ ok })
    })().catch(() => e.ports[0]?.postMessage({ ok: false })),
  )
})
