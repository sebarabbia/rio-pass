import type { TestRole } from '@/lib/accounts'

/** Las tres cuentas de la fecha de prueba a las que se entra con un link (las crea create_test_event). */
export const TEST_ROLES: Record<TestRole, { label: string; email: string }> = {
  rrpp: { label: 'RRPP', email: 'rrpp@prueba.invalid' },
  puerta: { label: 'Acreditador', email: 'puerta@prueba.invalid' },
  cliente: { label: 'Cliente', email: 'cliente@prueba.invalid' },
}

export const isTestRole = (value: unknown): value is TestRole => typeof value === 'string' && Object.hasOwn(TEST_ROLES, value)

export const isTestCode = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{20,200}$/.test(value)
