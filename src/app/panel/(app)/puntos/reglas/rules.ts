// Las reglas de puntos como las ve el organizador, y su validación (misma que la tabla).
import type { PointsRuleKey, PointsRules } from '@/lib/rewards-shared'

type RuleField = { key: PointsRuleKey; label: string; hint?: string }

export const RULE_GROUPS: { id: string; title: string; fields: RuleField[] }[] = [
  {
    id: 'cuenta',
    title: 'Cuenta y compras',
    fields: [
      { key: 'registro', label: 'Crear la cuenta' },
      { key: 'compra', label: 'Comprar anticipada', hint: 'Por cada entrada.' },
    ],
  },
  {
    id: 'asistencia',
    title: 'Asistencia',
    fields: [
      { key: 'asistencia', label: 'Venir a Rio', hint: 'Una vez por noche.' },
      { key: 'racha_2', label: '2 fechas seguidas', hint: 'Se suma a los de esa noche.' },
      { key: 'racha_3', label: '3 fechas seguidas' },
      { key: 'racha_4', label: '4 fechas seguidas' },
      { key: 'racha_5', label: '5 fechas seguidas o más', hint: 'Cada noche que sigue la racha.' },
      {
        key: 'asistencia_perfecta',
        label: 'Asistencia perfecta',
        hint: 'Se suma en la última fecha: cargá antes todas las de la temporada, aunque sea en borrador.',
      },
    ],
  },
  {
    id: 'compartidas',
    title: 'Entradas compartidas y RRPP',
    fields: [
      { key: 'qr_extra', label: 'QR extra', hint: 'Al dueño de la cuenta, por cada QR después del primero.' },
      { key: 'invitado_rrpp', label: 'Invitado que entra', hint: 'Al RRPP, por cada uno.' },
    ],
  },
]

const FIELDS = RULE_GROUPS.flatMap((group) => group.fields)

export const ruleMax = (key: PointsRuleKey) => (key === 'asistencia_perfecta' ? 5000 : 1000)

/** Lo escrito en el formulario, tal cual (para no perderlo si hay un error). */
export type RuleValues = Partial<Record<PointsRuleKey, string>>

export function readRules(formData: FormData): RuleValues {
  return Object.fromEntries(FIELDS.map(({ key }) => [key, String(formData.get(key) ?? '').trim()]))
}

type Parsed = { rules: PointsRules; error?: undefined } | { rules?: undefined; error: string; field: PointsRuleKey }

export function parseRules(values: RuleValues): Parsed {
  const rules: Partial<PointsRules> = {}
  for (const { key, label } of FIELDS) {
    const raw = values[key] ?? ''
    const points = Number(raw)
    if (!/^\d{1,4}$/.test(raw) || points > ruleMax(key)) {
      return { error: `“${label}” tiene que ser un número entero de 0 a ${ruleMax(key).toLocaleString('es-AR')}.`, field: key }
    }
    rules[key] = points
  }
  return { rules: rules as PointsRules } // FIELDS tiene las diez reglas
}
