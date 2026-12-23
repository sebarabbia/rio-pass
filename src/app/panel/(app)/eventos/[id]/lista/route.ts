import type { NextRequest } from 'next/server'
import { formatLongNight, formatMoment, formatTime } from '@/lib/format'
import { requireStaff } from '@/lib/panel'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f-]{36}$/
/** Lo que se usa de cada fila de door_sync (ver ListRow en la puerta). */
type Row = [id: string, hash: string, holder: string | null, sector: string | null, kind: string, status: string, usedAt: string | null]

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const byName = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

/**
 * Lista de la puerta en papel, por si esa noche no anda ningún celular: todos los que pueden entrar,
 * por orden alfabético, con un casillero para tachar. Es una hoja suelta, sin el menú del panel.
 */
export async function GET(_request: NextRequest, { params }: RouteContext<'/panel/eventos/[id]/lista'>) {
  const { id } = await params
  if (!UUID_RE.test(id)) return new Response('No existe esa fecha', { status: 404 })
  await requireStaff(`/panel/eventos/${id}`)

  const supabase = await createClient()
  const [{ data: event }, { data, error }] = await Promise.all([
    supabase.from('events').select('name, starts_at, secret:event_secrets(name)').eq('id', id).maybeSingle(),
    supabase.rpc('door_sync', { _event_id: id }), // trae todas juntas (una consulta común corta en 1000)
  ])
  if (!event || error) return new Response('No se pudo armar la lista. Probá de nuevo.', { status: event ? 503 : 404 })

  // Una fila por persona y sector: quien compró cuatro aparece una vez, con cuatro casilleros.
  const people = new Map<string, { name: string; sector: string; left: number; used: string[] }>()
  let total = 0
  for (const [, , holder, sector, , status, usedAt] of (data as unknown as { tickets: Row[] }).tickets) {
    if (status === 'anulado') continue
    total += 1
    const name = holder?.trim() || 'Sin nombre'
    const key = `${name.toLowerCase()}|${sector ?? ''}`
    const row = people.get(key) ?? { name, sector: sector ?? '', left: 0, used: [] }
    if (status === 'usado') row.used.push(usedAt ? formatTime(usedAt) : 'sí')
    else row.left += 1
    people.set(key, row)
  }
  const rows = [...people.values()].sort((a, b) => byName.compare(a.name, b.name) || byName.compare(a.sector, b.sector))
  const title = `${event.secret?.name ?? event.name}, ${formatLongNight(event.starts_at)}`

  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Lista ${esc(title)}</title><style>
body{margin:24px;font:14px/1.35 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#000;background:#fff}
header{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:16px}
h1{margin:0;font-size:20px}p{margin:4px 0 0;color:#444}
button{min-height:44px;padding:0 20px;border:0;border-radius:8px;background:#2b3a3f;color:#fff;font:inherit;font-weight:600;cursor:pointer}
ul{columns:3 230px;column-gap:28px;margin:0;padding:0;list-style:none}
li{display:flex;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid #ccc;break-inside:avoid}
b{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:600}small{color:#444}
i{flex:none;display:inline-block;width:13px;height:13px;border:1.5px solid #000;align-self:center}
@media print{body{margin:0;font-size:11px}button{display:none}@page{margin:12mm}}
</style></head><body><header><div><h1>${esc(title)}</h1><p>${total} QR. Lista del ${esc(formatMoment(new Date().toISOString()))}.</p></div><button onclick="print()">Imprimir</button></header><ul>
${rows.map((r) => `<li><b>${esc(r.name)}</b><small>${esc([r.sector, r.used.length ? `entró ${r.used.join(', ')}` : ''].filter(Boolean).join(' · '))}</small>${'<i></i>'.repeat(r.left)}</li>`).join('\n')}
</ul></body></html>`
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } })
}
