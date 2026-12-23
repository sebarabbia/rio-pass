/**
 * Guarda en el celular lo que hace falta para abrir una página sin internet (ver public/sw.js):
 * la puerta y el QR de cada entrada. En cualquier otra página el navegador funciona como siempre.
 */
export async function keepForOffline(extra: string[] = []) {
  if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return false
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    const { active } = await navigator.serviceWorker.ready
    if (!active) return false
    // La primera vez la página ya se bajó sin pasar por el guardado: se le pasa la lista de lo que usó.
    const used = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .filter((u) => u.startsWith(`${location.origin}/_next/static/`))
    return await new Promise<boolean>((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = (e) => resolve(!!e.data?.ok)
      setTimeout(() => resolve(false), 30_000)
      active.postMessage({ type: 'guardar', page: location.pathname, files: [...new Set([...used, ...extra])] }, [port2])
    })
  } catch {
    return false // sin esto la página anda igual, solo que necesita internet para abrirse
  }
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
