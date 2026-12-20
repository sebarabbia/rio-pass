// Las reglas de puntos como las ve el organizador, y su validación (misma que la tabla).
import type { PointsRuleKey, PointsRules } from '@/lib/rewards-shared'

type RuleField = { key: PointsRuleKey; label: string; hint: string }

export const RULE_GROUPS: { id: string; title: string; note?: string; fields: RuleField[] }[] = [
  {
    id: 'cuenta',
    title: 'Cuenta y compras',
    fields: [
      { key: 'registro', label: 'Crear la cuenta', hint: 'Una sola vez, la primera vez que la persona ingresa.' },
      { key: 'compra', label: 'Comprar anticipada', hint: 'Por cada entrada comprada en la web. Si se anula, se descuentan.' },
    ],
  },
  {
    id: 'asistencia',
    title: 'Asistencia',
    note: 'Las fechas seguidas se suman a los puntos de esa noche. Los cambios valen para las próximas noches: lo que ya se sumó no se toca.',
    fields: [
      { key: 'asistencia', label: 'Venir a Rio', hint: 'Una vez por noche, al escanear el QR en la puerta.' },
      { key: 'racha_2', label: '2 fechas seguidas', hint: 'La segunda noche.' },
      { key: 'racha_3', label: '3 fechas seguidas', hint: 'La tercera noche.' },
      { key: 'racha_4', label: '4 fechas seguidas', hint: 'La cuarta noche.' },
      { key: 'racha_5', label: '5 fechas seguidas o más', hint: 'Cada noche que sigue la racha.' },
      {
        key: 'asistencia_perfecta',
        label: 'Asistencia perfecta',
        hint: 'En la última fecha de la temporada, a quien fue a todas (mínimo 2). Cargá las que faltan aunque sea en borrador: si no, se toma la última publicada como el cierre.',
      },
    ],
  },
  {
    id: 'compartidas',
    title: 'Entradas compartidas y RRPP',
    note: 'Cuando entran varios QR de la misma cuenta en una noche, el primero vale como asistencia y cada otro suma “QR extra”. Al RRPP se le suma “Invitado que entra” por cada invitado suyo que pasa la puerta.',
    fields: [
      { key: 'qr_extra', label: 'QR extra', hint: 'Para el dueño de la cuenta, por cada QR después del primero.' },
      { key: 'invitado_rrpp', label: 'Invitado que entra', hint: 'Para el RRPP, por cada invitado.' },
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
