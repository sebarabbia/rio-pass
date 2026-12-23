/*
 * Rio Pass sin internet. Hace dos cosas y nada más:
 *   1. /panel/puerta: si no hay conexión (o el servidor no anda), abre la última copia guardada.
 *   2. /qr/<código>: lo mismo con el QR de una entrada que ya se abrió una vez en este celular.
 * Los archivos de la web (/_next/static, íconos, lector de QR) no cambian nunca con el mismo
 * nombre, así que se sirven guardados. Todo lo demás pasa de largo, sin tocarlo.
 */
const FILES = 'rio-archivos-v1'
const PAGES = 'rio-paginas-v1'
const MAX_FILES = 400
const MAX_QR = 30
const WAIT_MS = 3000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

const isFile = (url) => url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/lector/') || url.pathname.startsWith('/icons/')
/** Qué tiene que tener la página para guardarla: así nunca queda guardado un error o el ingreso. */
const markOf = (path) => (path === '/panel/puerta' ? 'data-puerta' : /^\/qr\/[\w-]+$/.test(path) ? 'data-entrada' : null)

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isFile(url)) e.respondWith(file(request))
  else if (request.mode === 'navigate' && markOf(url.pathname)) e.respondWith(page(e, url.pathname))
})

async function file(request) {
  const cache = await caches.open(FILES)
  const saved = await cache.match(request, { ignoreVary: true })
  if (saved) return saved
  const res = await fetch(request)
  if (res.ok && res.type === 'basic') cache.put(request, res.clone()).then(() => trim(cache, MAX_FILES)).catch(() => {})
  return res
}

async function trim(cache, max, only = () => true) {
  const keys = (await cache.keys()).filter(only)
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k)
}

/** Guarda la página solo si llegó entera y es la que tiene que ser. */
async function save(path, res) {
  if (!res.ok || res.redirected || res.type !== 'basic') return false
  const html = await res.text()
  if (!html.includes(markOf(path)) || !html.includes('</html>')) return false
  const cache = await caches.open(PAGES)
  await cache.delete(path)
  await cache.put(path, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  await trim(cache, MAX_QR, (r) => new URL(r.url).pathname.startsWith('/qr/'))
  return true
}

async function page(e, path) {
  const saved = await (await caches.open(PAGES)).match(path)
  const network = fetch(e.request)
  if (!saved) {
    const res = await network
    e.waitUntil(save(path, res.clone()).catch(() => {}))
    return res
  }
  const late = new Promise((ok) => setTimeout(() => ok(null), WAIT_MS))
  if (path === '/panel/puerta') {
    // La puerta se revisa entera antes de mostrarla: si vino un error o manda a ingresar de nuevo
    // (la base no contestó), se abre la guardada, que sigue validando con la lista del celular.
    const fresh = network.then(async (res) => ((await save(path, res.clone()).catch(() => false)) ? res : null)).catch(() => null)
    e.waitUntil(fresh)
    return (await Promise.race([fresh, late])) ?? saved
  }
  const fresh = network.catch(() => null)
  e.waitUntil(fresh.then((res) => res && save(path, res.clone()).catch(() => {})))
  const res = await Promise.race([fresh, late])
  return res && res.status < 500 ? res.clone() : saved
}

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'guardar') return
  const { page: path, files } = e.data
  e.waitUntil(
    (async () => {
      const cache = await caches.open(FILES)
      const results = await Promise.all(
        files.map(async (u) => {
          if (await cache.match(u, { ignoreVary: true })) return true
          const res = await fetch(u).catch(() => null)
          if (!res?.ok) return false
          await cache.put(u, res)
          return true
        }),
      )
      let ok = results.every(Boolean)
      if (markOf(path)) ok = (await save(path, await fetch(path, { credentials: 'same-origin' })).catch(() => false)) && ok
      e.ports[0]?.postMessage({ ok })
    })().catch(() => e.ports[0]?.postMessage({ ok: false })),
  )
})
