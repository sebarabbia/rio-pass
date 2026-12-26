'use client'

import { useState, useTransition } from 'react'
import { toast } from '@/components/Toast'
import type { TestRole } from '@/lib/accounts'
import { enterAs } from './actions'

const ROLES: { role: TestRole; label: string }[] = [
  { role: 'rrpp', label: 'RRPP' },
  { role: 'puerta', label: 'Acreditador' },
  { role: 'cliente', label: 'Cliente' },
]

export function EnterAs() {
  return (
    <ul className="pn-test-roles">
      {ROLES.map((r) => (
        <RoleCard key={r.role} {...r} />
      ))}
    </ul>
  )
}

function RoleCard({ role, label }: { role: TestRole; label: string }) {
  const [link, setLink] = useState<{ url: string; svg: string } | null>(null)
  const [pending, start] = useTransition()

  const make = () =>
    start(async () => {
      const made = await enterAs(role).catch(() => null)
      if (made) setLink(made)
      else toast('No se pudo armar el link. Probá de nuevo.', 'error')
    })

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      toast('Link copiado')
    } catch {
      window.prompt('Copiá el link:', link.url)
    }
  }

  return (
    <li className="pn-test-role">
      <h3>{label}</h3>
      {link && <div className="pn-test-qr" role="img" aria-label={`QR para entrar como ${label}`} dangerouslySetInnerHTML={{ __html: link.svg }} />}
      <div className="pn-actions">
        {link && (
          <button type="button" className="pn-btn is-secondary" onClick={() => void copy()}>
            Copiar link
          </button>
        )}
        <button type="button" className={`pn-btn ${link ? 'is-ghost' : 'is-secondary'}`} onClick={make} disabled={pending} aria-busy={pending} aria-label={link ? `Otro link para ${label}` : `Entrar como ${label}`}>
          {pending ? 'Armando…' : link ? 'Otro' : 'Entrar'}
        </button>
      </div>
    </li>
  )
}
