'use client'

import { useId, useState, useTransition } from 'react'
import { RewardModal } from '@/components/RewardModal'
import { toast } from '@/components/Toast'
import { deliverRrppQrs } from './actions'

const MAX = 1000

type Props = {
  eventId: string
  /** A quiénes se les entrega: uno, o todos los de la lista. */
  ids: string[]
  /** Con uno solo, su nombre. */
  name?: string
  /** Cantidad con la que arranca la ventana. */
  initial: number
  /** Ya los tiene: la ventana cambia la cantidad en lugar de entregarlos. */
  delivered?: boolean
  className?: string
  children: React.ReactNode
}

/** Botón «Entregar QRs»: abre la ventana de confirmación con la cantidad, y recién ahí los entrega. */
export function DeliverQrs({ eventId, ids, name, initial, delivered = false, className = 'pn-btn is-sm', children }: Props) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(String(initial))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const id = useId()

  const quantity = /^\d{1,4}$/.test(text) ? Number(text) : 0
  const valid = quantity >= 1 && quantity <= MAX
  const many = ids.length > 1
  const qrs = `${quantity} ${quantity === 1 ? 'QR' : 'QRs'}`

  function set(value: number) {
    setError(null)
    setText(String(Math.min(MAX, Math.max(1, value))))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    if (!valid) return setError(`Poné una cantidad entre 1 y ${MAX}.`)
    start(async () => {
      const result = await deliverRrppQrs(eventId, ids, quantity, delivered).catch(() => ({
        error: 'No se pudo guardar. Revisá la conexión y probá de nuevo.',
        count: 0,
      }))
      if (result.error) return setError(result.error)
      setOpen(false)
      // Mientras la ventana estaba abierta, otra persona pudo entregarle a alguien de la lista.
      const count = result.count ?? 0
      if (count === 0) toast(many ? 'Ya tenían sus QRs: no se cambió nada' : `${name} ya tenía sus QRs: no se cambió nada`, 'error')
      else toast(many ? `${qrs} para ${count === 1 ? '1 RRPP' : `cada uno de los ${count} RRPP`}` : `${name}: ${qrs}`)
    })
  }

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setText(String(initial))
          setError(null)
          setOpen(true)
        }}
      >
        {children}
      </button>
      {open && (
        <RewardModal titleId={`${id}-t`} busy={pending} className="pn-dialog" onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="fe-deliver" noValidate>
            {/* Recibe el foco al abrir: así no se abre el teclado del celular encima de la ventana. */}
            <h2 id={`${id}-t`} className="pn-dialog-title" tabIndex={-1} autoFocus>
              {many ? `¿Cuántos QRs para cada uno de los ${ids.length} RRPP?` : `¿Cuántos QRs para ${name}?`}
            </h2>
            <div className="fe-stepper">
              <button type="button" aria-label="Uno menos" disabled={pending || quantity <= 1} onClick={() => set(quantity - 1)}>−</button>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                maxLength={4}
                aria-label="Cantidad de QRs"
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-n`}
                value={text}
                disabled={pending}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  setError(null)
                  setText(e.target.value.replace(/\D/g, ''))
                }}
              />
              <button type="button" aria-label="Uno más" disabled={pending || quantity >= MAX} onClick={() => set(quantity + 1)}>+</button>
            </div>
            <p id={`${id}-n`} className={error ? 'pn-error' : 'pn-muted'} role={error ? 'alert' : undefined}>
              {error ?? (valid ? split(quantity) : '\u00a0')}
            </p>
            <button type="submit" className="pn-btn is-block" disabled={pending}>
              {pending ? 'Guardando…' : !valid ? 'Entregar' : delivered ? `Dejar en ${qrs}` : `Entregar ${qrs}`}
            </button>
          </form>
        </RewardModal>
      )}
    </>
  )
}

function split(quantity: number) {
  return quantity === 1 ? 'Solo el suyo para entrar.' : `Contando el suyo: ${quantity === 2 ? 'el otro lo puede' : `los otros ${quantity - 1} los puede`} transferir.`
}
