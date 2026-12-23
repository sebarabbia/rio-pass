// Los redirect()/notFound() de Next viajan como errores con este prefijo: quien atrapa los errores
// de una Server Action tiene que dejarlos pasar.
export function isNextControlFlow(err: unknown): err is { digest: string } {
  return typeof err === 'object' && err !== null && 'digest' in err && String(err.digest).startsWith('NEXT_')
}
