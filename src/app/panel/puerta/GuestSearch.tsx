'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTime } from '@/lib/format'
import { TICKET_KIND_LABEL, type TicketKind } from '@/lib/rewards-shared'
import type { DoorEngine, ListRow, Snapshot } from './engine'
import { askDoor } from './session'

type Guest = { id: string; holder: string | null; sector: string | null; kind: TicketKind; status: string; usedAt: string | null; issuer: string | null; position: number | null }
type Found = { id: string; holder: string | null; sector: string | null; kind: TicketKind; status: string; used_at: string | null; issuer: string | null; order_position: number | null }
const SHOWN = 30
const SEARCH_TIMEOUT_MS = 5000

const fromRow = (r: ListRow): Guest => ({ id: r[0], holder: r[2], sector: r[3], kind: r[4] as TicketKind, status: r[5], usedAt: r[6], issuer: r[8], position: r[9] })

/** "General · de Juan P.". Una entrada canjeada figura emitida por su dueño: ahí se dice qué es. */
function guestDetail(g: Guest) {
  const from = g.kind === 'premio' ? TICKET_KIND_LABEL.premio : g.issuer ? `de ${g.issuer}` : null
  const n = g.position ? `entrada ${g.position}` : null
  return [g.sector, from, n].filter(Boolean).join(' · ') || TICKET_KIND_LABEL[g.kind]
}

/** Un mail o un número de compra no están en la lista del celular: los busca la base. */
const needsServer = (q: string) => q.includes('@') || /\d/.test(q)

/**
 * Buscar por nombre a quien no puede mostrar el QR. Los nombres salen de la lista del celular:
 * aparecen mientras se escribe y sin conexión. "Dar ingreso" valida igual que si lo escanearan.
 */
export function GuestSearch({ eventId, engine, version, onAdmit, onClose }: { eventId: string; engine: DoorEngine; version: Snapshot; onAdmit: (ticketId: string) => Promise<void>; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<{ query: string; guests: Guest[] | null } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const term = query.trim()
  const ask = term.length >= 2 && (needsServer(term) || version.tickets === null)

  // `version` cambia con cada ingreso: el estado de cada persona queda al día.
  const local = useMemo(() => (version && term.length >= 2 && !ask ? engine.search(term, SHOWN) : null), [engine, version, term, ask])

  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!ask) return
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      const data = await askDoor<Found[]>('door_search', { _event_id: eventId, _query: term }, SEARCH_TIMEOUT_MS, ctrl.signal)
      if (ctrl.signal.aborted) return
      setRemote({
        query: term,
        guests:
          data?.map((g) => {
            // Si está en la lista del celular, vale lo que sabe la puerta (un ingreso sin mandar, una respuesta perdida).
            const mine = engine.row(g.id)
            return mine ? fromRow(mine) : { id: g.id, holder: g.holder, sector: g.sector, kind: g.kind, status: g.status, usedAt: g.used_at, issuer: g.issuer, position: g.order_position }
          }) ?? null,
      })
    }, 300)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [ask, term, eventId, engine, version.count])

  const guests = ask ? (remote?.query === term ? remote.guests?.slice(0, SHOWN) : undefined) : local?.rows.map(fromRow)
  const failed = ask && remote?.query === term && remote.guests === null
  const more = ask ? (remote?.guests?.length ?? 0) > SHOWN : !!local?.more

  async function admit(g: Guest) {
    if (!confirm(`¿Dar ingreso a ${g.holder ?? 'esta persona'}? Pedile el DNI para confirmar que es la persona de la entrada.`)) return
    setQuery('')
    onClose()
    await onAdmit(g.id)
  }

  return (
    <div className="door-sheet" role="dialog" aria-modal="true" aria-label="Buscar por nombre">
      <div className="door-sheet-bar">
        <input
          ref={inputRef}
          type="search"
          className="input"
          placeholder="Nombre, email o número de compra"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="search"
          aria-label="Nombre, email completo o número de compra"
        />
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cerrar
        </button>
      </div>
      <div className="door-sheet-body" aria-live="polite">
        {failed ? (
          <p className="door-notice">Sin conexión solo se puede buscar por nombre.</p>
        ) : term.length < 2 ? null : !guests ? (
          <p className="muted small">Buscando…</p>
        ) : guests.length === 0 ? (
          <p className="muted small">No hay nadie con ese dato en esta fecha.</p>
        ) : (
          <ul className="list guest-results">
            {guests.map((g) => (
              <li key={g.id} className="guest-row">
                <div className="guest-info">
                  <p className="guest-name">{g.holder ?? 'Sin nombre'}</p>
                  <p className="muted small">{guestDetail(g)}</p>
                </div>
                {g.status === 'valido' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void admit(g)}>
                    Dar ingreso
                  </button>
                ) : (
                  <span className={`pill ${g.status === 'usado' ? 'pill-muted' : 'pill-bad'}`}>
                    {g.status === 'usado' ? `Entró ${g.usedAt ? formatTime(g.usedAt) : ''}`.trim() : 'Anulado'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {more && <p className="muted small">Hay más: agregá el apellido.</p>}
      </div>
    </div>
  )
}
