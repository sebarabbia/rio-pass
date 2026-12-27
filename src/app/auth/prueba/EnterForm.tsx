'use client'

import { useEffect, useState } from 'react'
import type { TestRole } from '@/lib/accounts'

/**
 * Un formulario común, que anda aunque la página no haya terminado de cargar. No es una Server Action:
 * con `no-referrer`, el navegador manda el origen vacío y Next la rechazaría.
 */
export function EnterForm({ role, code, label }: { role: TestRole; code: string; label: string }) {
  const [sent, setSent] = useState(false)

  // Al volver con «atrás» la página reaparece como había quedado.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setSent(false)
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])

  return (
    <form
      method="post"
      action="/auth/prueba/entrar"
      style={{ width: '100%' }}
      onSubmit={(e) => {
        if (sent) e.preventDefault() // el segundo toque encontraría el código ya usado
        else setSent(true)
      }}
    >
      <input type="hidden" name="rol" value={role} />
      <input type="hidden" name="c" value={code} />
      <button type="submit" className="btn btn-primary btn-tall btn-block" aria-busy={sent}>
        {sent ? 'Entrando…' : label}
      </button>
    </form>
  )
}
