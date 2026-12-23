import { Fragment } from 'react'

/** "Vie 22 ene · 23:30 h · Sector General" que baja de renglón por dato entero, sin dejar un punto colgando. */
export function Dots({ items }: { items: (string | null | undefined | false)[] }) {
  return (
    <span className="dots">
      {items
        .filter((item): item is string => !!item)
        .map((item, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="sr-only"> · </span>}
            <span>{item}</span>
          </Fragment>
        ))}
    </span>
  )
}
