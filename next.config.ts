import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // La fuente de las imágenes de vista previa (WhatsApp) se lee del disco en el servidor (ver lib/og.tsx).
  outputFileTracingIncludes: {
    '/**/opengraph-image*': ['./src/assets/fonts/**/*'],
    '/opengraph-image*': ['./src/assets/fonts/**/*'],
  },
  // El panel de organizadores y la puerta se mudaron a /panel: los links viejos (y la app
  // de la puerta ya instalada en los celulares) siguen funcionando.
  async redirects() {
    return [
      { source: '/organizador', destination: '/panel/eventos', permanent: false },
      { source: '/organizador/eventos/nuevo', destination: '/panel/eventos/nueva', permanent: false },
      { source: '/organizador/eventos/:id/invitaciones', destination: '/panel/eventos/:id/cortesias', permanent: false },
      { source: '/organizador/eventos/:id/ventas', destination: '/panel/eventos/:id/vendidas', permanent: false },
      { source: '/organizador/eventos/:id/rrpp', destination: '/panel/eventos/:id/rrpp', permanent: false },
      { source: '/organizador/eventos/:id', destination: '/panel/eventos/:id', permanent: false },
      { source: '/organizador/temporadas', destination: '/panel/eventos', permanent: false },
      { source: '/organizador/:path*', destination: '/panel/:path*', permanent: false },
      { source: '/puerta', destination: '/panel/puerta', permanent: false },
    ]
  },
}

export default nextConfig
