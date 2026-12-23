import { connection } from 'next/server'
import { createPublicClient } from '@/lib/supabase/public'

/**
 * Lo llama el cron de Vercel cuatro veces por día (vercel.json: en el plan gratis cada tarea
 * corre una vez por día, por eso son cuatro). En el plan gratis, Supabase pausa la base después
 * de 7 días con poco uso y la web queda sin login, QR ni puerta: pide "unas pocas consultas por
 * día" para no pausarla. Lee solo lo que ve cualquier visitante.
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
