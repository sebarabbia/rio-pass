import type { Metadata, Viewport } from 'next'
import { Toaster } from '@/components/Toast'
import './panel.css'
import './styles/eventos.css'
import './styles/resumen.css'
import './styles/fecha.css'
import './styles/gente.css'
import './styles/tickets.css'

// /panel: el área de trabajo de organizadores y de la puerta, aparte del sitio público
// (sin su menú ni su pie). Nada de esto se indexa.
export const metadata: Metadata = {
  title: { default: 'Panel', template: '%s · Panel de Rio' },
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { themeColor: '#1b2629' }

export default function PanelRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster />
    </>
  )
}
