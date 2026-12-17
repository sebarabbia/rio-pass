'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/** Pestañas de una fecha del panel. La activa se marca por la URL. */
export function EventTabs({ id }: { id: string }) {
  const pathname = usePathname()
  const nav = useRef<HTMLElement>(null)
  const base = `/panel/eventos/${id}`
  const tabs = [
    { href: base, label: 'Resumen' },
    { href: `${base}/editar`, label: 'Editar' },
    { href: `${base}/entradas`, label: 'Entradas' },
    { href: `${base}/vendidas`, label: 'Vendidas y cortesías' },
    { href: `${base}/cortesias`, label: 'Enviar cortesías' },
    { href: `${base}/rrpp`, label: 'RRPP' },
  ]

  // En el celular las pestañas se deslizan: la activa tiene que quedar a la vista.
  useEffect(() => {
    const el = nav.current
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!el || !active) return
    const left = active.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft
    if (left < el.scrollLeft || left + active.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.max(0, left - 16)
    }
  }, [pathname])

  return (
    <nav ref={nav} className="pn-tabs" aria-label="Secciones de la fecha">
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={pathname === tab.href ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
