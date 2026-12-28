'use client'

import { useMemo, useState } from 'react'
import type { BulkResult } from '@/lib/accounts'
import { parseList, sheetToList } from '@/lib/rrpp-list'
import { bulkAddRrpp } from './actions'

const CHUNK = 40

const STATUS_LABEL: Record<BulkResult['status'], string> = {
  creado: 'Cuenta creada',
  actualizado: 'Tenía cuenta: ahora es RRPP',
  ya_era_rrpp: 'Ya era RRPP (se actualizó su organizador)',
  otro_perfil: 'Tiene otro perfil (no se cambió)',
  error: 'Error',
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function BulkRrppForm({ organizers, me }: { organizers: { id: string; name: string }[]; me: string }) {
  const [text, setText] = useState('')
  const [managerId, setManagerId] = useState(me)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [results, setResults] = useState<BulkResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheets, setSheets] = useState<{ name: string; list: string }[]>([])
  const [sheet, setSheet] = useState(0)
  const { people, skipped, repeated } = useMemo(() => parseList(text), [text])
  const busy = progress !== null && progress.done < progress.total

  /** El Excel se lee acá, en el navegador, y queda en el recuadro para revisarlo antes de cargar. */
  async function readFile(file: File) {
    setError(null)
    setResults(null)
    try {
      const { readXlsx } = await import('@/lib/xlsx')
      const found = readXlsx(new Uint8Array(await file.arrayBuffer()))
        .map((s) => ({ name: s.name, list: sheetToList(s.rows) }))
        .filter((s) => s.list)
      if (found.length === 0) {
        setError('Ese Excel no tiene ningún email.')
        return
      }
      setSheets(found)
      setSheet(0)
      setText(found[0].list)
    } catch {
      setError('No se pudo abrir ese archivo. Guardalo como Excel (.xlsx), sin contraseña.')
    }
  }

  async function submit() {
    setError(null)
    setResults(null)
    const all: BulkResult[] = []
    setProgress({ done: 0, total: people.length })
    try {
      for (let i = 0; i < people.length; i += CHUNK) {
        all.push(...(await bulkAddRrpp(people.slice(i, i + CHUNK), managerId)))
        setProgress({ done: Math.min(i + CHUNK, people.length), total: people.length })
      }
      setResults(all)
      if (all.every((r) => r.status !== 'error')) {
        setText('')
        setSheets([])
      }
    } catch {
      setError('Se cortó la carga. Lo que ya se cargó quedó guardado: tocá «Cargar» de nuevo y sigue con el resto.')
      setResults(all)
    } finally {
      setProgress(null)
    }
  }

  const count = (status: BulkResult['status']) => results?.filter((r) => r.status === status).length ?? 0
  const problems = results?.filter((r) => r.status === 'error' || r.status === 'otro_perfil') ?? []

  return (
    <div className="pn-form gn-bulk">
      <div className="gn-bulk-file">
        <input
          id="bulk-file"
          type="file"
          className="gn-sr"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Se vacía para poder elegir de nuevo el mismo archivo ya corregido.
            e.target.value = ''
            if (file) void readFile(file)
          }}
        />
        <label htmlFor="bulk-file" className="pn-btn is-secondary gn-photo-pick" aria-disabled={busy}>
          Subir Excel
        </label>
        {sheets.length > 1 && (
          <select
            aria-label="Hoja del Excel"
            value={sheet}
            disabled={busy}
            onChange={(e) => {
              const i = Number(e.target.value)
              setSheet(i)
              setText(sheets[i].list)
            }}
          >
            {sheets.map((s, i) => (
              <option key={s.name} value={i}>
                Hoja: {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="pn-field">
        <label className="pn-label" htmlFor="bulk-text">
          O pegá la lista: nombre, email y celular, una persona por renglón
        </label>
        <textarea
          id="bulk-text"
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Sofía Martínez\tsofi@gmail.com\t343 456 7890\nJuan Pérez, juanp@gmail.com, 343 111 2222'}
          spellCheck={false}
          readOnly={busy}
          aria-describedby="bulk-count"
        />
        <p id="bulk-count" className="pn-hint" aria-live="polite">
          {people.length > 0 ? `${plural(people.length, 'persona', 'personas')} para cargar.` : text.trim() ? 'Todavía no hay renglones con email.' : ''}
          {skipped > 0 ? ` ${plural(skipped, 'renglón sin email se saltea', 'renglones sin email se saltean')}.` : ''}
          {repeated > 0 ? ` ${plural(repeated, 'repetido', 'repetidos')}.` : ''}
        </p>
      </div>
      <label className="pn-field gn-bulk-manager">
        <span>Organizador responsable</span>
        <select value={managerId} onChange={(e) => setManagerId(e.target.value)}>
          {organizers.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.id === me ? ' (vos)' : ''}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="pn-error" role="alert">
          {error}
        </p>
      )}
      <div>
        <button type="button" className="pn-btn" disabled={busy || people.length === 0} aria-busy={busy} onClick={() => void submit()}>
          {busy && progress ? `Cargando ${progress.done} de ${progress.total}…` : people.length ? `Cargar ${people.length} RRPP` : 'Cargar RRPP'}
        </button>
      </div>

      {results && results.length > 0 && (
        <div className={`pn-notice ${problems.length > 0 ? '' : 'is-ok'} gn-bulk-results`} role="status">
          <p>
            <strong>Carga terminada.</strong>
          </p>
          <ul className="gn-bulk-counts">
            <li>{plural(count('creado'), 'cuenta nueva', 'cuentas nuevas')}</li>
            <li>{plural(count('actualizado'), 'pasó a RRPP', 'pasaron a RRPP')}</li>
            <li>{plural(count('ya_era_rrpp'), 'ya era RRPP', 'ya eran RRPP')}</li>
            {problems.length > 0 && <li>{plural(problems.length, 'con problemas', 'con problemas')}</li>}
          </ul>
          {problems.length > 0 && (
            <ul className="gn-bulk-problems">
              {problems.map((r) => (
                <li key={r.email}>
                  <span className="gn-break">{r.email}</span>: {STATUS_LABEL[r.status]}
                  {r.detail ? ` (${r.detail})` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
