'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/** Pestañas de una fecha del panel. La activa se marca por la URL. */
export function EventTabs({ id, isTest = false }: { id: string; isTest?: boolean }) {
  const pathname = usePathname()
  const nav = useRef<HTMLElement>(null)
  const base = `/panel/eventos/${id}`
  const tabs = [
    { href: base, label: 'Resumen' },
    { href: `${base}/vendidas`, label: 'Ventas' },
    { href: `${base}/cortesias`, label: 'Cortesías' },
    { href: `${base}/rrpp`, label: 'RRPP' },
    { href: `${base}/entradas`, label: 'Tickets' },
    { href: `${base}/editar`, label: 'Editar' },
    ...(isTest ? [{ href: `${base}/prueba`, label: 'Prueba' }] : []), // solo en la fecha de prueba
  ]

  // En el celular entran las seis; con la letra agrandada se deslizan, y la activa tiene que quedar a la vista.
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
    <nav ref={nav} className="pn-tabs is-fit" aria-label="Secciones de la fecha">
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={pathname === tab.href ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
