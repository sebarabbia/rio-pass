/**
 * Dirección propia del panel (admin.<dominio>). Con ADMIN_HOST definida, el panel y la puerta viven ahí
 * y el resto del sitio en NEXT_PUBLIC_SITE_URL. Si falta alguna de las dos (o son la misma), no cambia
 * nada: /panel anda en todas las direcciones, como siempre.
 */
type Hosts = { admin: URL; site: URL }

/** "admin.ejemplo.com.ar" o "https://admin.ejemplo.com.ar/" -> URL. Null si no se entiende. */
function toUrl(value: string | undefined, protocol: string) {
  const text = value?.trim()
  if (!text) return null
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `${protocol}//${text}`)
    return url.host ? url : null
  } catch {
    return null
  }
}

function getHosts(): Hosts | null {
  const site = toUrl(process.env.NEXT_PUBLIC_SITE_URL, 'https:')
  if (!site) return null
  const admin = toUrl(process.env.ADMIN_HOST, site.protocol)
  // La misma dirección en las dos daría una redirección sin fin.
  return admin && admin.host !== site.host ? { admin, site } : null
}

// Lo que admin atiende sin mandarlo al sitio: el panel, el ingreso con Google o por mail y la API.
// Los archivos (sw.js, manifest, íconos, lector) ni siquiera pasan por el proxy.
const ADMIN_PATHS = ['/panel', '/auth', '/api', '/_next', '/_vercel']

/** Adónde hay que mandar este pedido porque su lugar es la otra dirección; null si está bien donde está. */
export function otherHostUrl(request: { method: string; headers: Headers; nextUrl: { pathname: string; search: string } }): string | null {
  const hosts = getHosts()
  if (!hosts) return null
  // Un formulario enviado no se redirige: se perdería lo que se mandó.
  if (request.method !== 'GET' && request.method !== 'HEAD') return null

  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').split(',')[0].trim().toLowerCase()
  const { pathname, search } = request.nextUrl
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`)

  if (host === hosts.admin.host) {
    if (pathname === '/') {
      // Tocó «Ver la web» desde el panel: va al sitio. Entrando a la dirección (escrita, guardada o desde
      // otra página), /panel lleva a cada cuenta a lo suyo: los eventos o la puerta.
      return request.headers.get('sec-fetch-site') === 'same-origin' ? `${hosts.site.origin}/` : `${hosts.admin.origin}/panel`
    }
    return ADMIN_PATHS.some(under) ? null : `${hosts.site.origin}${pathname}${search}`
  }
  if (host === hosts.site.host && under('/panel')) return `${hosts.admin.origin}${pathname}${search}`
  return null
}
