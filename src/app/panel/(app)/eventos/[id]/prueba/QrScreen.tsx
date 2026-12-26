'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { testQrs, type TestQr, type TestQrKind } from './actions'

const KINDS: { kind: TestQrKind; label: string; none: string }[] = [
  { kind: 'valido', label: 'Válidos', none: 'Ya entraron todos.' },
  { kind: 'usado', label: 'Ya usado', none: 'Todavía no entró nadie.' },
  { kind: 'anulado', label: 'Anulado', none: 'No hay ninguno anulado.' },
  { kind: 'inventado', label: 'Inventado', none: '' },
]
const LOOK_MS = 1000 // cada cuánto se mira si ya lo leyeron
const PASSED_MS = 700 // el "Entró" antes de pasar al siguiente
const FEW = 3 // con estos por mostrar se piden más

/** Pantalla completa con un QR tras otro para leer con el celular de la puerta. El siguiente aparece solo. */
export function QrScreen({ eventId }: { eventId: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="pn-btn"
        onClick={() => {
          dialog.current?.showModal()
          setOpen(true)
        }}
      >
        Mostrar QR
      </button>
      <dialog ref={dialog} className="pn-qr-screen" aria-label="QR para escanear" onClose={() => setOpen(false)}>
        {open && <Screen eventId={eventId} onClose={() => dialog.current?.close()} />}
      </dialog>
    </>
  )
}

function Screen({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const [kind, setKind] = useState<TestQrKind>('valido')
  return (
    <>
      <div className="pn-qr-bar">
        <div className="pn-qr-kinds" role="group" aria-label="Qué QR mostrar">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>
              {k.label}
            </button>
          ))}
        </div>
        <button type="button" className="pn-btn is-secondary" onClick={onClose}>
          Cerrar
        </button>
      </div>
      <Line key={kind} eventId={eventId} kind={kind} />
    </>
  )
}

/** Los QR de un tipo, de a uno. */
function Line({ eventId, kind }: { eventId: string; kind: TestQrKind }) {
  const [line, setLine] = useState<TestQr[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [passed, setPassed] = useState(false)
  const shownRef = useRef(new Set<string>())
  const loadingRef = useRef(false)
  const current = line?.[0]

  const load = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    const more = await testQrs(eventId, kind).catch(() => null)
    loadingRef.current = false
    setFailed(!more)
    if (more) setLine((prev) => [...(prev ?? []), ...more.filter((q) => !shownRef.current.has(q.id) && !prev?.some((p) => p.id === q.id))])
  }, [eventId, kind])

  // Al abrir, y cuando quedan pocos (o ninguno) se piden más.
  const left = line?.length
  useEffect(() => {
    if (left === undefined || (kind === 'valido' && left > 0 && left <= FEW)) void Promise.resolve().then(load)
  }, [left, kind, load])

  const next = useCallback(() => {
    setPassed(false)
    setLine((prev) => {
      if (prev?.[0]) shownRef.current.add(prev[0].id)
      return prev?.slice(1) ?? null
    })
  }, [])

  // ¿Ya lo leyeron? Una consulta liviana, directo a la base.
  const id = current?.id
  useEffect(() => {
    if (kind !== 'valido' || !id) return
    const supabase = createClient()
    let over = false
    let timer: number | undefined
    const look = async () => {
      const { data } = await supabase.from('tickets').select('status').eq('id', id).maybeSingle()
      if (over) return
      if (data && data.status !== 'valido') {
        setPassed(true)
        timer = window.setTimeout(next, PASSED_MS)
      } else timer = window.setTimeout(() => void look(), LOOK_MS)
    }
    timer = window.setTimeout(() => void look(), LOOK_MS)
    return () => {
      over = true
      window.clearTimeout(timer)
    }
  }, [id, kind, next])

  if (failed && !current) {
    return (
      <div className="pn-qr-body">
        <p>No se pudieron traer los QR.</p>
        <button type="button" className="pn-btn is-secondary" onClick={() => void load()}>
          Probar de nuevo
        </button>
      </div>
    )
  }
  if (!line) return <div className="pn-qr-body" aria-busy="true" />
  if (!current) {
    return (
      <div className="pn-qr-body">
        <p role="status">{KINDS.find((k) => k.kind === kind)!.none}</p>
      </div>
    )
  }
  return (
    <div className="pn-qr-body">
      <div className={`pn-qr-big${passed ? ' is-passed' : ''}`}>
        <div role="img" aria-label="Código QR" dangerouslySetInnerHTML={{ __html: current.svg }} />
        {passed && <p role="status">Entró</p>}
      </div>
      {current.name && (
        <p className="pn-qr-name">
          <strong>{current.name}</strong>
          {current.sector && <span>{current.sector}</span>}
        </p>
      )}
    </div>
  )
}
