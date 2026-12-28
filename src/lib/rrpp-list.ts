import type { Person } from '@/lib/accounts'

// La lista de RRPP para cargar: pegada como texto o sacada de un Excel.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^[+\d][\d\s()-]{5,29}$/

const isEmail = (cell: string) => EMAIL_RE.test(cell)
const isPhone = (cell: string) => PHONE_RE.test(cell) && cell.replace(/\D/g, '').length >= 6

/**
 * Una persona por renglón (columnas separadas por tab, coma o punto y coma) en
 * cualquier orden: nombre, email y celular. Si hay tabs separan solo los tabs,
 * así «Pérez, Juan» queda entero.
 */
export function parseList(text: string): { people: Person[]; skipped: number; repeated: number } {
  const people: Person[] = []
  let skipped = 0
  let repeated = 0
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(line.includes('\t') ? '\t' : /[;,]/).map((c) => c.trim()).filter(Boolean)
    if (cells.length === 0) continue
    const email = cells.find(isEmail)?.toLowerCase()
    if (!email) {
      skipped++
      continue
    }
    if (seen.has(email)) {
      repeated++
      continue
    }
    seen.add(email)
    const phone = cells.find((c) => !isEmail(c) && isPhone(c)) ?? null
    const fullName = cells.find((c) => !isEmail(c) && c !== phone) ?? ''
    people.push({ email, full_name: fullName, phone })
  }
  return { people, skipped, repeated }
}

const plain = (cell: string) => cell.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

type Columns = { email: number[]; name: number; lastName: number; phone: number }

/** Qué hay en cada columna según los títulos. Null si el renglón no es el de los títulos. */
function readTitles(row: string[]): Columns | null {
  if (row.some(isEmail)) return null
  const titles = row.map(plain)
  const email = titles.flatMap((t, i) => (/mail|correo/.test(t) ? [i] : []))
  if (email.length === 0) return null
  const other = (t: string) => /usuario|instagram|organizador|responsable|cargo|jefe/.test(t)
  return {
    email,
    name: titles.findIndex((t, i) => /nombre|name|^rrpp$/.test(t) && !email.includes(i) && !other(t)),
    lastName: titles.findIndex((t) => /^apellidos?$/.test(t)),
    phone: titles.findIndex((t, i) => /celu|^cel\b|tel|whats|wsp|wpp|movil|phone/.test(t) && !email.includes(i)),
  }
}

/** «(0343) 456.7890 / 343…» → «0343 456 7890»: el primer número, con los signos que acepta la base. */
const cleanPhone = (cell: string) =>
  cell
    .split('/')[0]
    .replace(/[^\d+\s-]/g, ' ')
    .replace(/^[^+\d]+/, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Pasa una hoja de Excel al texto que entiende parseList. Vacío si no tiene ningún email. */
export function sheetToList(rows: string[][]): string {
  if (!rows.some((row) => row.some(isEmail))) return ''
  const titlesAt = rows.findIndex((row) => readTitles(row) !== null)
  const columns = titlesAt >= 0 ? readTitles(rows[titlesAt]) : null

  const lines: string[] = []
  for (const row of rows.slice(titlesAt + 1)) {
    const texts = row.filter((c) => /\p{L}/u.test(c) && !c.includes('@'))
    let email = row.find(isEmail) ?? ''
    let name = texts[0] ?? ''
    let phone: string
    if (columns) {
      email = columns.email.map((i) => row[i] ?? '').find(isEmail) ?? ''
      if (columns.name >= 0 || columns.lastName >= 0) {
        name = [row[columns.name], row[columns.lastName]].filter(Boolean).join(' ')
      }
      phone = cleanPhone(row[columns.phone] ?? '')
    } else {
      // Sin títulos, el número más largo es el celular (y no el DNI).
      const digits = (c: string) => c.replace(/\D/g, '').length
      phone = row
        .filter((c) => !/[\p{L}@]/u.test(c))
        .map(cleanPhone)
        .filter(isPhone)
        .reduce((best, c) => (digits(c) > digits(best) ? c : best), '')
    }
    if (email || name || phone) lines.push([name, email, phone].join('\t').trimEnd())
  }
  return lines.join('\n')
}
