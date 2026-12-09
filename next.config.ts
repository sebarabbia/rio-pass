import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // La fuente de las imágenes de vista previa (WhatsApp) se lee del disco en el servidor (ver lib/og.tsx).
  outputFileTracingIncludes: {
    '/**/opengraph-image*': ['./src/assets/fonts/**/*'],
    '/opengraph-image*': ['./src/assets/fonts/**/*'],
  },
}

export default nextConfig
