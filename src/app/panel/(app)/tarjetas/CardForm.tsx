'use client'

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { SubmitButton } from '@/components/SubmitButton'
import { nfcErrorMessage, nfcSupported, normalizeUid, startNfcScan } from '@/lib/nfc'
import { createCard, type CardFormState } from './actions'

const noopSubscribe = () => () => {}

export function CardForm() {
  const [state, formAction] = useActionState<CardFormState, FormData>(createCard, {})
  const canNfc = useSyncExternalStore(noopSubscribe, nfcSupported, () => false)
  const [scanning, setScanning] = useState(false)
  const [nfcMsg, setNfcMsg] = useState<string | null>(null)
  const uidRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Si se sale de la página con el lector prendido, se apaga.
  useEffect(() => () => abortRef.current?.abort(), [])

  async function readCard() {
    if (scanning) {
      abortRef.current?.abort()
      setScanning(false)
      setNfcMsg(null)
      return
    }
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setScanning(true)
    setNfcMsg('Apoyá la tarjeta en el dorso del celular…')
    try {
      await startNfcScan(
        (raw) => {
          const uid = normalizeUid(raw)
          ctrl.abort()
          setScanning(false)
          if (!uid) return setNfcMsg('La tarjeta no informó un número legible. Probá con otra.')
          if (uidRef.current) uidRef.current.value = uid
          navigator.vibrate?.(80)
          setNfcMsg(`Tarjeta leída: ${uid}`)
        },
        () => setNfcMsg('No se pudo leer. Apoyala de nuevo y dejala quieta un segundo.'),
        ctrl.signal,
      )
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setScanning(false)
        setNfcMsg(nfcErrorMessage(err))
      }
    }
  }

  return (
    <section className="pn-panel" aria-labelledby="h-card-form">
      <h2 id="h-card-form" className="pn-panel-title">
        Cargar tarjeta
      </h2>
      <form action={formAction} className="pn-form" noValidate>
        <div className="pn-field">
          <label className="pn-label" htmlFor="card-uid">
            Número de la tarjeta
          </label>
          {canNfc && (
            <button type="button" onClick={readCard} className="pn-btn is-secondary is-block" aria-pressed={scanning}>
              {scanning ? 'Esperando tarjeta… (tocá para cancelar)' : 'Leer con NFC'}
            </button>
          )}
          {nfcMsg && (
            <p className="pn-hint" aria-live="polite">
              {nfcMsg}
            </p>
          )}
          <input
            ref={uidRef}
            id="card-uid"
            name="uid"
            className="pn-num"
            placeholder="04:91:58:0A:8C:19:90"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            aria-describedby="card-uid-hint"
          />
          <p id="card-uid-hint" className="pn-hint">
            {canNfc ? 'Apoyala o escribí el número a mano.' : 'Escribí el número de serie (en Android con Chrome también se puede leer apoyándola).'}
          </p>
        </div>
        <div className="pn-form-row">
          <div className="pn-field">
            <label className="pn-label" htmlFor="card-label">
              Etiqueta
            </label>
            <input id="card-label" name="label" maxLength={40} placeholder="N° 001" aria-describedby="card-label-hint" />
            <p id="card-label-hint" className="pn-hint">
              Opcional, por ejemplo el número impreso.
            </p>
          </div>
          <div className="pn-field">
            <label className="pn-label" htmlFor="card-email">
              Asignar a
            </label>
            <input
              id="card-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              placeholder="cliente@gmail.com"
              aria-describedby="card-email-hint"
            />
            <p id="card-email-hint" className="pn-hint">
              Opcional: el email de cualquier cuenta (cliente o RRPP). Si la vendés después, dejalo vacío.
            </p>
          </div>
        </div>
        {state.error && (
          <p className="pn-error" role="alert">
            {state.error}
          </p>
        )}
        {state.message && (
          <p className="pn-notice is-ok" role="status">
            {state.message}
          </p>
        )}
        <div>
          <SubmitButton className="pn-btn" pendingText="Guardando…">
            Guardar tarjeta
          </SubmitButton>
        </div>
      </form>
    </section>
  )
}
