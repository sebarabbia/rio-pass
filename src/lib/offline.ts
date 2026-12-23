/**
 * Guarda en el celular lo que hace falta para abrir una página sin internet (ver public/sw.js):
 * la puerta y el QR de cada entrada. En cualquier otra página el navegador funciona como siempre.
 */
const AGAIN_MS = 15_000

/** 'no': este navegador no puede guardar páginas (o es la versión de desarrollo). */
async function keepForOffline(extra: string[]): Promise<'ok' | 'again' | 'no'> {
  if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return 'no'
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    const { active } = await navigator.serviceWorker.ready
    if (!active) return 'again'
    // La primera vez la página ya se bajó sin pasar por el guardado: se le pasa la lista de lo que usó.
    const used = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .filter((u) => u.startsWith(`${location.origin}/_next/static/`))
    return await new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = (e) => resolve(e.data?.ok ? 'ok' : 'again')
      setTimeout(() => resolve('again'), 30_000)
      active.postMessage({ type: 'guardar', page: location.pathname, files: [...new Set([...used, ...extra])] }, [port2])
    })
  } catch {
    return 'again'
  }
}

/** Prueba hasta que quede guardada (la señal se puede cortar justo ahí). Devuelve cómo dejar de probar. */
export function keepTrying(extra: string[] = [], onDone?: () => void) {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false
  const attempt = async () => {
    if (stopped || busy) return
    busy = true
    clearTimeout(timer)
    const r = await keepForOffline(extra)
    busy = false
    if (stopped) return
    if (r === 'again') timer = setTimeout(attempt, AGAIN_MS)
    else {
      stop()
      onDone?.()
    }
  }
  const stop = () => {
    stopped = true
    clearTimeout(timer)
    window.removeEventListener('online', attempt)
  }
  window.addEventListener('online', attempt)
  void attempt()
  return stop
}

/** Al salir de la cuenta: se borran las páginas guardadas (tienen datos de la persona). */
export async function forgetPages() {
  try {
    const names = await caches.keys()
    await Promise.all(names.filter((n) => n.startsWith('rio-paginas')).map((n) => caches.delete(n)))
  } catch {
    /* no hay nada guardado */
  }
}
