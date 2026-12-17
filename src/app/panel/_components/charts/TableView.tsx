/**
 * La versión en tabla de un gráfico (para leer los valores exactos y para lectores de
 * pantalla). Las columnas desde `numericFrom` van alineadas a la derecha.
 */
export function TableView({
  caption,
  head,
  rows,
  numericFrom = 1,
}: {
  caption: string
  head: string[]
  rows: { key: string; cells: string[] }[]
  numericFrom?: number
}) {
  if (!rows.length) return null
  return (
    <details className="pn-ch-tv">
      <summary>Ver como tabla</summary>
      <div className="pn-table-wrap">
        <table className="pn-table">
          <caption className="pn-ch-sr">{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={i >= numericFrom ? 'is-num' : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className={i >= numericFrom ? 'is-num' : undefined}>
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
