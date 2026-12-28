import { redirect } from 'next/navigation'
import { Suspense } from 'react'

type Props = PageProps<'/panel/eventos/[id]/rrpp'>

/** La pestaña RRPP ahora es parte de «Cortesías (RRPP)»: los links guardados siguen andando. */
export default function OldRrppPage(props: Props) {
  return (
    <Suspense>
      <Go {...props} />
    </Suspense>
  )
}

async function Go({ params }: Props): Promise<null> {
  const { id } = await params
  redirect(`/panel/eventos/${encodeURIComponent(id)}/cortesias?estado=rrpp`)
}
