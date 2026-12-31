'use client'

import { useState } from 'react'
import { voidInvitations } from '@/actions/invitations'
import { ActionForm } from '@/components/ActionForm'
import { ConfirmSubmit } from '@/components/ConfirmSubmit'
import { courtesyNotice, whatsappLink } from '@/lib/share'
import type { Courtesy } from './people'

const RECENT = 5
const STEP = 50

const sent = (c: Courtesy) => c.valid.length + c.used + c.voided

type Props = { rows: Courtesy[]; event: { id: string; name: string }; when: string; origin: string }

/** Cortesías enviadas: al lado del formulario, las últimas; expandido, el historial entero con sus datos y acciones. */
export function CourtesyHistory({ rows, event, when, origin }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(STEP)
  const q = query.trim().toLowerCase()
  const found = open && q ? rows.filter((c) => [c.name, c.email, c.phone, c.issuer].some((v) => v?.toLowerCase().includes(q))) : rows

  return (
    <section className={`pn-panel is-flush fe-history${open ? ' is-open' : ''}`} aria-labelledby="h-historial">
      <div className="pn-panel-head">
        <h2 id="h-historial" className="pn-panel-title">
          Cortesías enviadas <span className="gn-title-count">{rows.length}</span>
        </h2>
        {rows.length > 0 && (
          <button type="button" className="pn-btn is-secondary is-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Achicar' : 'Expandir'}
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="pn-empty">
          <p>Todavía no enviaste ninguna.</p>
        </div>
      ) : !open ? (
        <ul className="fe-moves">
          {rows.slice(0, RECENT).map((c) => (
            <li key={c.key}>
              <span className="fe-move-who">
                <Name c={c} />
                <span className="pn-cell-sub">
                  {sent(c)} QR{c.valid.length + c.used === 0 ? ', anulada' : c.issuer ? `, por ${c.issuer}` : ''}
                </span>
              </span>
              <span className="fe-move-at pn-num">{c.at}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="fe-filters is-one">
            <label className="pn-field fe-filter-grow">
              <span>Buscar</span>
              <input type="search" placeholder="Nombre, email, celular o quién la mandó" value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
          {found.length === 0 ? (
            <div className="pn-empty">
              <p>No hay cortesías con “{query}”.</p>
            </div>
          ) : (
            <div className="pn-table-wrap">
              <table className="pn-table is-stack fe-people">
                <thead>
                  <tr>
                    <th scope="col">Invitado</th>
                    <th scope="col">Enviada</th>
                    <th scope="col">Ticket</th>
                    <th scope="col" className="is-num">QR</th>
                    <th scope="col" className="is-num">Ya entraron</th>
                    <th scope="col">Estado</th>
                    <th scope="col" className="is-tight"><span className="fe-sr">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {found.slice(0, limit).map((c) => (
                    <Row key={c.key} c={c} event={event} when={when} origin={origin} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {found.length > limit && (
            <p className="fe-panel-foot">
              <button type="button" className="pn-btn is-secondary is-sm" onClick={() => setLimit(limit + STEP)}>Ver más</button>
            </p>
          )}
        </>
      )}
    </section>
  )
}

function Name({ c }: { c: Courtesy }) {
  return (
    <span className="fe-name">
      <span className="fe-strong">{c.name}</span>
      {c.isRrpp && <span className="pn-chip is-dark">RRPP</span>}
    </span>
  )
}

function Row({ c, event, when, origin }: { c: Courtesy } & Omit<Props, 'rows'>) {
  const left = c.valid.length
  const all = left + c.used === 0
  return (
    <tr className={all ? 'fe-row-void' : undefined}>
      <td className="fe-who">
        <Name c={c} />
        {c.phone && <span className="pn-cell-sub">{c.phone}</span>}
        {c.email && <span className="pn-cell-sub">{c.email}</span>}
      </td>
      <td className="fe-meta">
        <span className="pn-num fe-line">{c.at}</span>
        {c.issuer && <span className="pn-cell-sub">por {c.issuer}</span>}
      </td>
      <td className="fe-meta">{c.sector ?? <span className="pn-muted">Sin ticket</span>}</td>
      <td data-label="QR" className="is-num fe-meta">
        {sent(c)}
        {c.voided > 0 && !all && <span className="pn-cell-sub">{c.voided === 1 ? '1 anulado' : `${c.voided} anulados`}</span>}
      </td>
      <td data-label="Ya entraron" className="is-num fe-meta">{c.used}</td>
      <td className="fe-state">
        <span className={`pn-chip${all ? ' is-bad' : left ? ' is-ok' : ''}`}>{all ? 'Anulada' : left ? 'Válida' : 'Usada'}</span>
      </td>
      <td className="fe-actions-cell">
        {left > 0 && (
          <div className="fe-row-actions">
            <a
              href={whatsappLink(c.phone, courtesyNotice({ name: c.name, count: left, eventName: event.name, when, email: c.email, origin, late: c.late }))}
              target="_blank"
              rel="noopener noreferrer"
              className="pn-btn is-secondary is-sm"
            >
              Avisar
            </a>
            {left > 1 && <VoidButton c={c} ids={c.valid.slice(0, 1)} eventId={event.id} label="Anular uno" />}
            <VoidButton c={c} ids={c.valid} eventId={event.id} label={left > 1 ? 'Anular todos' : 'Anular'} />
          </div>
        )}
      </td>
    </tr>
  )
}

function VoidButton({ c, ids, eventId, label }: { c: Courtesy; ids: string[]; eventId: string; label: string }) {
  const many = ids.length > 1
  return (
    <ActionForm action={voidInvitations} success={many ? `${ids.length} QR de ${c.name} anulados` : `QR de ${c.name} anulado`}>
      <input type="hidden" name="eventId" value={eventId} />
      {ids.map((id) => (
        <input key={id} type="hidden" name="ticketId" value={id} />
      ))}
      <ConfirmSubmit
        message={many ? `¿Anular los ${ids.length} QR de ${c.name}? Ya no van a servir para entrar.` : `¿Anular ${c.valid.length > 1 ? 'uno de los QR' : 'el QR'} de ${c.name}? Ya no va a servir para entrar.`}
        className="pn-btn is-danger is-sm"
      >
        {label}
      </ConfirmSubmit>
    </ActionForm>
  )
}
