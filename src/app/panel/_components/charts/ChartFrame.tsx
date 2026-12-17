'use client'

import {
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { tipText, type Tip } from './tip'

// Capa de interacción de los gráficos (que se dibujan en el servidor): un cartelito al
// pasar el mouse o al tocar una marca, y recorrido con las flechas del teclado.
// Sin JavaScript queda el title de cada marca y la tabla de "Ver como tabla".

type Active = {
  index: number
  tip: Tip
  byKey: boolean
  box: { left: number; top: number; width: number; height: number }
  x: number
  y: number
  width: number
}

const noSubscribe = () => () => {}

function readTip(el: HTMLElement): Tip | null {
  try {
    const tip = JSON.parse(el.dataset.tip ?? '') as Tip
    return tip && typeof tip.t === 'string' && Array.isArray(tip.r) ? tip : null
  } catch {
    return null
  }
}

function marks(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-tip]'))
}

/** Con la capa andando, los title nativos sobran (saldrían dos carteles a la vez). */
function dropTitles(root: HTMLElement) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-tip][title]')) el.removeAttribute('title')
}

export function ChartFrame({ label, children }: { label: string; children: ReactNode }) {
  // true recién después de hidratar: recién ahí la capa reemplaza a los title nativos.
  const live = useSyncExternalStore(noSubscribe, () => true, () => false)
  const [active, setActive] = useState<Active | null>(null)

  function show(root: HTMLElement, list: HTMLElement[], index: number, byKey: boolean) {
    const el = list[index]
    const tip = el ? readTip(el) : null
    if (!el || !tip) {
      setActive(null)
      return
    }
    const base = root.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    const anchor = (el.querySelector<HTMLElement>('[data-anchor]') ?? el).getBoundingClientRect()
    setActive({
      index,
      tip,
      byKey,
      box: { left: rect.left - base.left, top: rect.top - base.top, width: rect.width, height: rect.height },
      x: rect.left - base.left + rect.width / 2,
      y: Math.min(anchor.top, rect.bottom) - base.top,
      width: base.width,
    })
  }

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    if (!live) return
    const root = event.currentTarget
    const list = marks(root)
    const index = list.findIndex((el) => {
      const r = el.getBoundingClientRect()
      return event.clientX >= r.left && event.clientX < r.right && event.clientY >= r.top && event.clientY < r.bottom
    })
    if (index === -1) {
      if (active && !active.byKey) setActive(null)
      return
    }
    if (active && active.index === index && !active.byKey) return
    show(root, list, index, false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const root = event.currentTarget
    const list = marks(root)
    if (!list.length) return
    const last = list.length - 1
    const current = active?.index ?? -1
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = Math.min(last, current + 1)
        break
      case 'ArrowLeft':
      case 'ArrowUp':
        next = Math.max(0, current - 1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Escape':
        if (active) {
          event.preventDefault()
          setActive(null)
        }
        return
      default:
        return
    }
    event.preventDefault()
    show(root, list, next, true)
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    const root = event.currentTarget
    dropTitles(root)
    if (event.target !== root || !root.matches(':focus-visible')) return
    const list = marks(root)
    if (list.length) show(root, list, 0, true)
  }

  // El cartel se apoya arriba de la marca; cerca de los bordes se alinea para no salirse.
  let side: 'start' | 'center' | 'end' = 'center'
  let place: CSSProperties = {}
  if (active) {
    side = active.x < 110 ? 'start' : active.x > active.width - 110 ? 'end' : 'center'
    place =
      side === 'start'
        ? { left: Math.max(0, active.x - 24), top: active.y }
        : side === 'end'
          ? { right: Math.max(0, active.width - active.x - 24), top: active.y }
          : { left: active.x, top: active.y }
  }

  return (
    <div
      className="pn-ch"
      data-live={live ? '' : undefined}
      tabIndex={live ? 0 : undefined}
      role={live ? 'group' : undefined}
      aria-label={live ? `${label}. Usá las flechas para recorrer los valores.` : undefined}
      onPointerEnter={(event) => {
        if (live) dropTitles(event.currentTarget)
      }}
      onPointerMove={onPointer}
      onPointerDown={onPointer}
      onPointerLeave={(event) => {
        // Con el dedo, el cartel queda hasta tocar otra cosa (si no, se iría al levantarlo).
        if (event.pointerType !== 'touch' && active && !active.byKey) setActive(null)
      }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={() => setActive(null)}
    >
      <div className="pn-ch-body" aria-hidden="true">
        {children}
      </div>
      {active && (
        <>
          <span className="pn-ch-hl" style={active.box} aria-hidden="true" />
          <div className="pn-ch-tip" data-side={side} style={place} aria-hidden="true">
            <p className="pn-ch-tip-title">{active.tip.t}</p>
            <ul>
              {active.tip.r.map(([name, value, key]) => (
                <li key={name}>
                  <span className={key ? `pn-ch-key pn-ch-c-${key}` : 'pn-ch-key'} />
                  <strong>{value}</strong>
                  <span>{name}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <p className="pn-ch-sr" aria-live="polite">
        {active?.byKey ? tipText(active.tip).replace(/\n/g, '. ') : ''}
      </p>
    </div>
  )
}
