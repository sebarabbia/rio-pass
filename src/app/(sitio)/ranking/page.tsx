import { permanentRedirect } from 'next/navigation'

// El ranking pasó a ser una sección de RIO REWARDS. Los links viejos siguen andando, también
// los que traían ?liga=: ya no hay ligas, así que el parámetro se ignora.
export default function RankingPage() {
  permanentRedirect('/rewards#ranking')
}
