import { connection } from 'next/server'
import { createPublicClient } from '@/lib/supabase/public'

/**
 * Lo llama todos los días el cron de Vercel (vercel.json). En el plan gratis, Supabase
 * pausa la base después de 7 días sin uso y la web queda sin login, QR ni puerta:
 * una consulta diaria la mantiene activa. Lee solo lo que ve cualquier visitante.
 */
export async function GET() {
  await connection()
  const { count, error } = await createPublicClient()
    .from('events')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'publicado')
  if (error) {
    console.error('keepalive', error)
    return Response.json({ ok: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  return Response.json({ ok: true, eventos: count ?? 0 }, { headers: { 'Cache-Control': 'no-store' } })
}
