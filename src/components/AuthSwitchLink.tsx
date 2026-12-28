'use client'

import { Link } from '@/components/Link'
import { useSearchParams } from 'next/navigation'

type Props = { href: '/ingresar' | '/registro' | '/recuperar' | '/activar'; className?: string; children: React.ReactNode }

/** Link entre las pantallas de ingreso que conserva a dónde volver (?next=). */
export function AuthSwitchLink({ href, className, children }: Props) {
  const next = useSearchParams().get('next')
  return (
    <Link href={next ? `${href}?next=${encodeURIComponent(next)}` : href} className={className}>
      {children}
    </Link>
  )
}
