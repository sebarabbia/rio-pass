# RIO REWARDS

Cómo funcionan los puntos y los premios. Los valores se cambian en **Panel → Puntos** (pestañas *Reglas* y *Premios*), sin tocar código. Lo técnico está en `supabase/migrations/20261218201305_rio_rewards.sql` y `20261220022121_rio_rewards_ajustes.sql`.

## Cómo se suman puntos

| Acción | Puntos | Cuándo |
| --- | --- | --- |
| Crear la cuenta | 5 | Una sola vez, al entrar por primera vez. |
| Comprar anticipada | 20 | Por cada entrada, cuando se aprueba el pago. Van a quien paga, aunque después pase la entrada. |
| Venir a Rio | 5 | Una vez por noche, cuando pasa por la puerta. |
| 2 / 3 / 4 fechas seguidas | 10 / 20 / 30 | Se suman a los 5 de esa noche. |
| 5 fechas seguidas o más | 50 | Cada noche que sigue la racha. Si falta a una, arranca de cero. |
| Asistencia perfecta | 100 | Fue a todas las fechas de la temporada (mínimo 2). Una vez por temporada. |
| Otro QR de la misma cuenta | 2 | Por cada QR extra que entra la misma noche (entradas compartidas por captura). |
| Invitado de un RRPP que entra | 2 | Para el RRPP, por cada invitado suyo que pasa por la puerta. |

Ejemplo: cinco viernes seguidos con cuenta nueva son 130 puntos (5 de la cuenta, 25 de asistencias y 100 de rachas).

## Que un RRPP no junte puntos de más

- Una cuenta cobra **una sola asistencia y una sola racha por noche**, aunque entren varios QR suyos. Los demás valen 2, no 5.
- El QR que regala un RRPP va a la cuenta del invitado (email obligatorio, un QR por persona y por fecha). Los 5 de la asistencia son del invitado; el RRPP cobra 2, y solo si entró. Si entra alguien con uno que el RRPP no transfirió (le mandó una captura), el RRPP cobra 2 igual, pero nadie suma la asistencia: ni el invitado ni el RRPP.
- Cada QR entra una vez y suma una vez. Con los 5 QR de siempre (incluido el suyo), un RRPP junta como mucho 13 puntos por noche, más su racha.

## Premios iniciales

| Premio | Puntos | Cuándo se puede canjear |
| --- | --- | --- |
| Descuento virtual (20%) | 35 | Siempre. |
| Entrada libre | 80 | Si hay una fecha habilitada (ver abajo). |
| Caja sorpresa | 100 | Siempre que quede algo para sortear. |
| Cerveza Miller | 120 | La noche del evento, de 2 a 4. |
| Abanico RIO | 150 | La noche del evento, de 2 a 4. |
| Gorro de RIO | 200 | La noche del evento, de 2 a 4. |

Todos se ven siempre normales. Si alguien toca **Canjear** cuando no se puede, ahí se le explica el motivo (por ejemplo, «Se puede canjear de 2 a 4 h, la noche del evento»). Solo lo agotado queda en gris. **Arrancan sin límite de stock:** cargá cuántos abanicos y gorros hay, así se agotan solos.

## Cómo se entrega cada uno

- **Cerveza y merch:** al canjear se genera un QR. En la puerta lo escanean, la pantalla se pone color arena con el nombre del premio, y le dan el ticket para la barra o el producto. Sirve una sola vez: si lo muestran de nuevo, sale en rojo con la hora en que se entregó. No cuenta como ingreso.
- **Entrada libre:** elige la fecha y recibe un QR de ingreso común. Al entrar suma asistencia como cualquiera.
- **Descuento:** lo elige al comprar. Uno por compra, sobre la entrada más cara.
- **Caja sorpresa:** se abre en el momento y lo que toca queda en su cuenta, sin pagar más puntos. Si es una entrada, elige la fecha después.

**Condiciones de la entrada libre:** la fecha está publicada y no es secreta, no pasaron más de 3 horas del comienzo, la persona no tiene otro QR para esa noche y queda cupo. El cupo es el tope de 1000 QR sin cargo, que ahora comparten RRPP (invitados y pases) y entradas canjeadas. Sale en el primer sector de la lista.

## Caja sorpresa

| Sale | Probabilidad | Vale | Aporta |
| --- | --- | --- | --- |
| Descuento | 45% | 35 | 15,75 |
| Entrada libre | 25% | 80 | 20 |
| Cerveza | 20% | 120 | 24 |
| Abanico | 7% | 150 | 10,5 |
| Gorro | 3% | 200 | 6 |

Cuesta 100 puntos y devuelve en promedio unos **76**: por eso conviene. Si un premio se queda sin stock sale del sorteo y las demás probabilidades suben. El promedio está en puntos, no en pesos.

## Anulaciones y reembolsos

- **Anular o devolver una entrada comprada:** se descuentan los puntos que sumó. Si ya los gastó, el saldo queda en negativo. Las entradas que ya se usaron conservan sus puntos.
- **Devolver una compra con descuento:** el descuento vuelve a quedar disponible.
- **Anular una entrada canjeada** (desde Vendidas): se devuelven solos los puntos que pagó. Si le tocó en una caja, no costó puntos: vuelve a su cuenta para que elija otra fecha.
- **Cancelar o eliminar una fecha:** las entradas canjeadas para esa noche se anulan solas, con la misma devolución. Si después la volvés a publicar, hay que canjearlas de nuevo.
- **Cancelar un canje** (Puntos → Canjes): devuelve puntos y stock. No se puede si el premio ya se entregó o se usó, ni mientras el descuento está reservado en una compra sin terminar.
- **Dos pagos con el mismo descuento:** el primero que entra usa el descuento. El segundo emite sus entradas igual y queda marcado en Vendidas para que decidas si lo devolvés.

## Qué cambió

- **Base:** reglas editables, catálogo de premios con foto, canjes con QR, entrega en la puerta, descuento en la compra, caja sorpresa y un ranking único. El valor de la asistencia ya no se carga por evento. Los puntos que ya estaban quedaron como estaban, y quienes ya habían entrado alguna vez a su cuenta recibieron los 5 de registro.
- **Web:** RIO REWARDS (`/rewards`) reemplaza al ranking por ligas, con premios, ranking con nombre completo y cómo se suma. Cada canje tiene su QR.
- **Panel y puerta:** Puntos se divide en Ranking, Premios, Canjes y Reglas. La puerta entrega premios. Resumen y Vendidas muestran las entradas canjeadas aparte.

## Decisiones que podés cambiar

En el panel:
- Comprar vale 20 y no 10. Con 20, cuatro entradas compradas alcanzan para una libre; con 10, ocho.
- Precios, horarios, stock y peso de cada premio en la caja.

Hay que tocar código:
- Las rachas de 6 o más siguen dando 50.
- Los puntos no vencen. El ranking cuenta solo lo ganado en la temporada, y canjear no baja el puesto.
- El personal (organizador, puerta, barra) no compite en el ranking, pero junta puntos y puede canjear. Los RRPP sí compiten.
- Un solo descuento por compra.
- Las probabilidades de la caja se ven en el panel, no en la web.
- Los premios de retiro se canjean solo con una fecha en curso y en su horario. Si no se retiran esa noche, el QR sirve otra noche, en el mismo horario.

## Para tener en cuenta

**Cargá todas las fechas de la temporada, aunque sea en borrador.** Si una noche no hay ninguna fecha futura cargada, el sistema entiende que la temporada terminó y le da los 100 de asistencia perfecta a quien haya ido a todas hasta ahí (alcanza con 2).
