import type { Metadata } from 'next'
import { Suspense } from 'react'
import { confirmLink } from '@/app/auth/actions'
import { SubmitButton } from '@/components/SubmitButton'

export const metadata: Metadata = { title: 'Confirmar cuenta', robots: { index: false } }

// A donde lleva el botón del mail de registro. Confirma recién al tocar: los correos
// que abren los links solos para revisarlos no gastan el link.
export default function ConfirmPage({ searchParams }: PageProps<'/confirmar'>) {
  return (
    <div className="page narrow">
      <h1 className="page-title">Ya casi</h1>
      <Suspense fallback={null}>
        <ConfirmForm searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function ConfirmForm({ searchParams }: Pick<PageProps<'/confirmar'>, 'searchParams'>) {
  const { token_hash: tokenHash, next } = await searchParams
  return (
    <form action={confirmLink} className="card form-card">
      <input type="hidden" name="token_hash" value={typeof tokenHash === 'string' ? tokenHash : ''} />
      <input type="hidden" name="next" value={typeof next === 'string' ? next : ''} />
      <SubmitButton pendingText="Confirmando…">Confirmar mi cuenta</SubmitButton>
    </form>
  )
}
