import { Logo } from '@/components/Logo'
import { rewardPhotoUrl } from '@/lib/rewards-shared'

/** Foto cuadrada de un premio. Si no tiene, va el logo sobre fondo noche (nunca una imagen rota). */
export function RewardPhoto({ path }: { path: string | null }) {
  const url = rewardPhotoUrl(path)
  return (
    <span className={`rw-photo${url ? '' : ' is-empty'}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto ya optimizada en Storage; el nombre va al lado
        <img src={url} alt="" loading="lazy" />
      ) : (
        <Logo title="" />
      )}
    </span>
  )
}
