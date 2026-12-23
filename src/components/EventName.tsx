/**
 * "Apertura · Temporada 2027" en dos líneas: lo que va después del primer punto baja y se achica
 * (.name-more), así el punto no queda colgando al final del renglón.
 */
export function EventName({ name }: { name: string }) {
  const [first, ...more] = name.split(' · ')
  if (more.length === 0) return name
  return (
    <>
      {first}
      <span className="sr-only"> · </span>
      <span className="name-more">{more.join(' · ')}</span>
    </>
  )
}
