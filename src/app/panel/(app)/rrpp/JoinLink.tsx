'use client'

import { useTransition } from 'react'
import { toast } from '@/components/Toast'
import { resetRrppLink } from './actions'

/** El link con el que cada RRPP se inscribe solo, a cargo de quien lo comparte. */
export function JoinLink({ link }: { link: string }) {
  const [pending, startTransition] = useTransition()

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      toast('Link copiado')
    } catch {
      window.prompt('Copiá el link:', link)
    }
  }

  function change() {
    if (!confirm('¿Cambiar el link de inscripción? El anterior deja de andar. Los que ya se sumaron siguen.')) return
    startTransition(async () => {
      try {
        const { error } = await resetRrppLink()
        if (error) toast(error, 'error')
        else toast('Link nuevo: copialo de nuevo')
      } catch {
        toast('No se pudo cambiar el link. Probá de nuevo.', 'error')
      }
    })
  }

  return (
    <section className="pn-panel gn-join" aria-labelledby="h-join">
      <div className="gn-join-text">
        <h2 id="h-join" className="pn-panel-title">
          Link de inscripción
        </h2>
        <p className="pn-muted pn-small">Se anotan solos y quedan a tu cargo.</p>
      </div>
      <button type="button" className="pn-btn" disabled={pending} onClick={() => void copy()}>
        Copiar link
      </button>
      <button type="button" className="pn-btn is-ghost" disabled={pending} aria-busy={pending} onClick={change}>
        {pending ? 'Cambiando…' : 'Cambiar link'}
      </button>
    </section>
  )
}
