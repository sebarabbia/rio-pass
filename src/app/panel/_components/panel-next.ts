/** Ruta interna del panel a la que volver después de ingresar (cualquier otra cosa: /panel). */
export function safePanelNext(value: string | null | undefined) {
  if (!value || !value.startsWith('/panel') || value.startsWith('//')) return '/panel'
  try {
    const url = new URL(value, 'https://rio.invalid')
    if (url.origin !== 'https://rio.invalid' || !url.pathname.startsWith('/panel')) return '/panel'
    return url.pathname + url.search + url.hash
  } catch {
    return '/panel'
  }
}
