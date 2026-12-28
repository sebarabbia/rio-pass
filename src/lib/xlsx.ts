import { strFromU8, unzipSync } from 'fflate'

// Lector mínimo de .xlsx para el navegador: un Excel es un zip con un XML por hoja.
// Devuelve solo texto (sin fórmulas, formatos ni fechas), que es lo que hace falta para una lista.

export type Sheet = { name: string; rows: string[][] }

const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag))

/** El texto de una celda o de un texto compartido, sin las guías de pronunciación que agrega Excel. */
const textOf = (node: Element) =>
  all(node, 't')
    .filter((t) => (t.parentNode as Element | null)?.localName !== 'rPh')
    .map((t) => t.textContent ?? '')
    .join('')

/** «C7» → 2 */
function columnOf(ref: string) {
  let n = 0
  for (const letter of ref.replace(/[^A-Z]/g, '')) n = n * 26 + letter.charCodeAt(0) - 64
  return n - 1
}

function cellText(cell: Element, shared: string[]) {
  const type = cell.getAttribute('t')
  if (type === 'inlineStr') return textOf(cell)
  const value = all(cell, 'v')[0]?.textContent ?? ''
  if (type === 's') return shared[Number(value)] ?? ''
  if (type === 'e' || value === '') return ''
  // Un celular cargado como número puede venir como 3.434567890E9.
  if (!type || type === 'n') return Number.isFinite(Number(value)) ? String(Number(value)) : value
  return value
}

/** Las hojas visibles de un .xlsx, en orden. Falla si el archivo no es un .xlsx o tiene contraseña. */
export function readXlsx(data: Uint8Array): Sheet[] {
  const files = unzipSync(data, { filter: (f) => /^xl\/(workbook|sharedStrings|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/i.test(f.name) })
  const xml = (path: string) => {
    const file = files[path]
    return file ? new DOMParser().parseFromString(strFromU8(file), 'application/xml') : null
  }
  const workbook = xml('xl/workbook.xml')
  const rels = xml('xl/_rels/workbook.xml.rels')
  if (!workbook || !rels) throw new Error('no_es_xlsx')

  const targets = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
  const sharedXml = xml('xl/sharedStrings.xml')
  const shared = sharedXml ? all(sharedXml, 'si').map(textOf) : []

  const sheets: Sheet[] = []
  for (const sheet of all(workbook, 'sheet')) {
    if ((sheet.getAttribute('state') ?? 'visible') !== 'visible') continue
    const relId = Array.from(sheet.attributes).find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? null
    const target = targets.get(relId) ?? ''
    const doc = xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    if (!doc) continue
    const rows = all(doc, 'row').map((row) => {
      const cells: string[] = []
      for (const cell of all(row, 'c')) {
        const ref = cell.getAttribute('r')
        cells[ref ? columnOf(ref) : cells.length] = cellText(cell, shared).replace(/\s+/g, ' ').trim()
      }
      return Array.from(cells, (c) => c ?? '')
    })
    sheets.push({ name: sheet.getAttribute('name') ?? '', rows })
  }
  return sheets
}
