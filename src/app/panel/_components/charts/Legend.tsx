/** Referencias de un gráfico: muestra de color + nombre (en color de texto) y, si hay, la cifra. */
export function Legend({ items }: { items: { key: string; label: string; value?: string; tick?: boolean }[] }) {
  return (
    <ul className="pn-ch-legend">
      {items.map((item) => (
        <li key={item.key}>
          <span className={item.tick ? 'pn-ch-sw is-tick' : `pn-ch-sw pn-ch-c-${item.key}`} aria-hidden="true" />
          <span>{item.label}</span>
          {item.value !== undefined && <span className="pn-ch-legend-val">{item.value}</span>}
        </li>
      ))}
    </ul>
  )
}
