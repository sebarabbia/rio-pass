# Rio Pass

Plataforma web del boliche Rio (Paraná): eventos, cuentas, invitaciones QR, tarjetas NFC de RRPP, venta de entradas, puntos y premios (RIO REWARDS) y, a futuro, bebidas. Ver [ROADMAP.md](ROADMAP.md) y [RIO-REWARDS.md](RIO-REWARDS.md).

## Stack

- **Next.js 16 (App Router, TypeScript)**: la mejor integración con Supabase (`@supabase/ssr`, login por cookies del lado del servidor), deploy en Vercel con HTTPS sin configuración y un solo proyecto para la web pública, los paneles y la lógica de servidor. Usa Cache Components: lo público se cachea y lo que depende de la sesión va dentro de `<Suspense>`.
- **Supabase**: Postgres + RLS, Auth y Storage (flyers). Proyecto `rio-pass` (ref `xupmwmmfdlumlvukoafa`, región São Paulo).
- **CSS propio** (`src/app/globals.css`) con la estética de marca: fondo `#2B3A3F`, logo vectorizado, Cormorant Garamond. Sin librerías de UI.
- **qrcode**: genera el QR (SVG) del lado del servidor.

## Estructura

```
docs/                        Demo NFC original (HTML estático, GitHub Pages)
supabase/migrations/         Esquema completo en SQL (ya aplicado al proyecto)
src/proxy.ts                 Refresca la sesión y protege /cuenta, /rrpp, /compra y /panel
src/lib/admin-host.ts        Panel en admin.<dominio> (opcional, ver Deploy)
next.config.ts               Redirige las direcciones viejas (/organizador/*, /puerta) al panel
src/lib/                     Clientes Supabase, auth (usuario + roles), eventos, RIO REWARDS, fechas, QR, WhatsApp, NFC, imágenes
src/components/              Logo, header, tarjetas, formularios e invitaciones (compartidos)
src/actions/                 Server Actions compartidas (invitaciones)
src/app/
  layout.tsx                 Documento, fuentes y estilos (sin menú)
  panel/                     Área de staff, separada de la web (ver "Panel"):
    (acceso)/ingresar/       Ingreso propio del panel (Google o email + contraseña)
    (acceso)/sin-acceso/     Para cuentas de cliente o RRPP que abren /panel
    (app)/                   Barra lateral fija + contenido:
      eventos/               Fechas por temporada (selector y alta de temporadas), nueva fecha
      eventos/[id]/          Pestañas de cada fecha: Resumen (números y gráficos), Editar,
                             Tickets, Ventas, Cortesías (RRPP)
      rrpp/, usuarios/       Listas de RRPP (alta masiva, responsables) y de usuarios (perfiles)
      puntos/                RIO REWARDS: ranking, premios, canjes, reglas y movimientos por persona
      tarjetas/              Tarjetas NFC (oculto en el menú, por ahora sin uso)
    puerta/                  App de la puerta a pantalla completa (acreditador)
    panel.css, styles/       Estética propia del panel (clara, con barra lateral noche)
  auth/confirm/              Destino del link de confirmación por mail y de la vuelta de Google
  (sitio)/                   Todo lo que lleva menú y pie:
    page.tsx                 Home pública con próximas fechas
    eventos/[slug]/          Detalle público (lugar, tickets, cómo entrar)
    qr/[code]/               Pantalla del QR que recibe el invitado (link de WhatsApp)
    rewards/                 RIO REWARDS: premios para canjear, ranking y cómo se suman puntos
    canje/[code]/            Pantalla del QR de un canje (se muestra en la puerta)
    compra/[orderId]/        Vuelta de Mercado Pago: estado del pago y las entradas compradas
    registro/, ingresar/     Alta e inicio de sesión (Google, o email + contraseña)
    recuperar/, activar/     Recuperar contraseña o activar una cuenta creada por Rio (manda el mail)
    cuenta/contrasena/       Elegir contraseña nueva (desde el mail o desde Mi cuenta)
    cuenta/                  Perfil: datos, Mis QR, Mis puntos (y Mis tarjetas si tiene)
    rrpp/                    Panel RRPP: fechas, cupo, generar y compartir QR sin cargo
```

## Correrlo localmente

Requisitos: Node 20+.

```bash
npm install
cp .env.example .env.local   # URL y publishable key de Supabase
npm run dev                  # http://localhost:3000
```

Otros comandos: `npm run build`, `npm run lint`, `npm run typecheck`, `npm run db:types` (regenera los tipos; requiere `npx supabase login`).

## Base de datos

Las migraciones en `supabase/migrations/` ya están aplicadas al proyecto `rio-pass`. Para otro proyecto: `npx supabase link --project-ref <ref>` y `npx supabase db push` (o pegarlas en orden en el SQL Editor).

- **Roles** (`user_roles`): cliente, rrpp, organizador, acreditador, barra. Un usuario puede tener varios. Todo usuario nuevo nace `cliente`; el organizador asigna el resto desde **Panel → Usuarios**.
- **Tablas**: `profiles`, `seasons`, `events`, `ticket_types` (tickets a la venta), `tickets` (QR), `nfc_cards`, `access_scans`, `attendances`, `points_ledger`, `points_rules`, `rewards`, `reward_redemptions`, `products`, `orders`, `order_items`, `payments`. Todas con RLS.
- **Funciones** (validan permisos por dentro, por eso el asesor de Supabase las marca como "SECURITY DEFINER ejecutable", es intencional):
  - `issue_invitations`: manda de 1 a 20 QR de cortesía a una persona, en un solo mail. Solo organizador. `issue_invitation` queda por compatibilidad.
  - `void_ticket`: anula un QR sin usar. El RRPP solo los que transfirió, y recupera uno para volver a transferir.
  - `get_ticket_by_code`: datos públicos de un QR a partir de su código (sin email ni teléfono).
  - `door_scan`: valida un ingreso en la puerta (QR, código, tarjeta NFC o elegido por nombre) de forma atómica. Cada lectura lleva un identificador: repetirla devuelve la misma respuesta. `validate_access` queda por compatibilidad.
  - `door_sync` / `door_undo` / `door_report`: lista de la fecha para validar sin conexión, deshacer un ingreso y estado de los celulares.
  - `door_stats`: contador de ingresos de la noche.
  - `deliver_reward`: entrega un premio en la puerta a partir del QR de canje, una sola vez y en su horario.
  - `rewards_catalog`, `reward_entry_events`: premios con su disponibilidad del momento y fechas para una entrada libre (públicas).
  - `redeem_reward`, `claim_reward_entry`, `my_discounts`, `my_rewards`, `my_redemption_windows`: canjear, elegir la fecha de una entrada que salió en la caja, descuentos y saldo del usuario logueado.
  - `get_redemption_by_code`: datos públicos de un canje a partir de su código.
  - `rewards_ranking`: ranking único de la temporada (nombre completo y puntos, sin datos de contacto).
  - `admin_rewards_ranking`, `cancel_redemption`: ranking con contacto y saldo, y cancelar un canje. Solo organizador.
  - `door_search`: busca QR de un evento por nombre, email completo o número de compra, solo acreditador u organizador.
  - `set_user_profile`, `set_rrpp_manager`, `set_rrpp_access`, `event_rrpp_board`: perfiles, responsables y habilitación de RRPP (organizador).
  - `rrpp_event_status`: estado del RRPP en cada fecha (habilitado, cupo, tope, su QR, cuántos le quedan para invitar y su organizador).
  - `my_rrpp_link`, `reset_rrpp_link` (organizador), `rrpp_link_valid` (pública) y `join_rrpp`: link de inscripción de RRPP.
  - `event_going_counts`: contador público de QR entregados por fecha.
- **Edge Function `pagos`** (`supabase/functions/pagos`): Mercado Pago Checkout Pro (crear el pago, webhook, consultar, devolver y pasar entradas). Funciones de la base solo para el servidor: `create_ticket_order`, `apply_mp_payment`, `transfer_ticket`; públicas: `event_ticket_offer`; organizador: `event_sales_summary`.
- **Edge Function `mails`** (`supabase/functions/mails`): manda las entradas, las devoluciones y las entradas pasadas. Los triggers de la base llenan `email_outbox` y la despiertan con `pg_net`; un cron (`pg_cron`) reintenta. Otro cron llama a `pagos/conciliar` para las compras cuyo aviso no llegó. Configuración en `MAILS.md`.
- **Edge Function `cuentas`** (`supabase/functions/cuentas`): crea cuentas sin contraseña (QR regalados a emails nuevos y alta masiva de RRPP). Verifica por dentro la sesión y el perfil de quien llama.
- Auxiliares en el esquema `private` (no expuesto por la API).

## Perfiles

Cada persona tiene **una sola cuenta y un solo perfil** (se cambia en Panel → Usuarios). Todos ven lo de cliente (próximas fechas, sus QR, sus puntos) y el perfil suma lo suyo:

| Perfil | Qué suma |
| --- | --- |
| Cliente | Nada más: fechas, sus QR, puntos, premios y ranking (a futuro, su tarjeta NFC comprada). |
| RRPP | Panel RRPP: su QR de temporada (una tarjeta, el mismo todas las fechas) y QR para regalar. Suma puntos por cada invitado que entra. |
| Acreditador | La puerta (`/panel/puerta`). |
| Organizador | Todo el panel (`/panel`), la puerta y QR sin límite. |

## Panel (`/panel`)

Organizadores y personal de puerta trabajan en **/panel**, separado de la web de clientes: tiene su propio ingreso (`/panel/ingresar`), su propia estética (clara, con una barra lateral fija) y no aparece en el menú de la web. La misma cuenta sirve de los dos lados. Un acreditador entra directo a la puerta; una cuenta de cliente o RRPP ve un aviso de que esa cuenta no usa el panel.

- **Eventos:** por defecto las fechas de la temporada actual (2027). El selector de temporada permite cambiar de temporada, crear una nueva y marcarla como actual. Cada fecha muestra QR emitidos, vendidas, cortesías e ingresos.
- **Cada fecha** tiene pestañas: **Resumen** (QR por origen, vendidas, recaudado, ingresos y gráficos por día, sector y media hora; función `event_dashboard`), **Editar**, **Tickets** (de **venta**: precio, cantidad, fechas de venta, ticket amigo y cargo por servicio; o de **cortesía**: sin cargo, no salen en la web; en los dos se elige si el QR vale toda la noche o hasta una hora, con multa después), **Ventas** (compras con devolución y todos los QR con filtros) y **Cortesías (RRPP)** (mandar cortesías a cualquier usuario, su historial al costado, que se expande, y los RRPP: entregar QRs, cupo, tope y control de historias). El panel no muestra ni manda el QR de nadie: cada uno lo ve en su mail y en su cuenta.
- **Fecha de prueba:** en Eventos, «Crear fecha de prueba» arma la Preapertura con 200 anticipadas y 1000 QR sin cargo inventados. En su pestaña **Prueba** están los links para entrar como RRPP, acreditador o cliente (`/auth/prueba`, de un solo uso), los QR para escanear y «Que entren». No cobra, no manda mails, no cuenta en el ranking y solo la ven los organizadores, las cuentas de prueba y quien tenga su dirección. «Borrar la prueba» la borra entera, con sus cuentas.
- **RRPP** y **Usuarios** en formato lista. **Puntos** (RIO REWARDS): **Ranking** por temporada, **Premios** (nombre, foto, puntos, horario y stock), **Canjes** y **Reglas** (cuánto suma cada acción).
- Las direcciones viejas (`/organizador/...`, `/puerta`) redirigen al panel. La app instalada de la puerta sigue funcionando.

## RRPP e invitaciones QR

1. **Alta:** Panel → RRPP → *Cargar RRPP*: se sube un Excel (.xlsx) o se pega la lista (nombre, email, celular). El Excel se lee en el navegador (`lib/xlsx.ts`), reconoce las columnas por sus títulos (`lib/rrpp-list.ts`) y queda en el recuadro para revisarlo antes de cargar. Se crea la cuenta de cada uno (Edge Function `cuentas`, con la clave de servicio que solo vive en Supabase) y queda a cargo del organizador elegido. Cada RRPP activa su cuenta en **/activar** eligiendo su contraseña.
2. **QR de temporada:** al hacerse RRPP (por el link, el Excel o el perfil) se le crea solo un QR único (`rrpp_passes`), que vale en todas las fechas publicadas de la temporada, una vez por noche. Por fecha hay un ticket `kind = 'rrpp'`, que guarda si entró. Se ve como una tarjeta (`components/RrppCard.tsx`) en /rrpp, Mi cuenta y `/qr/<código>`. Si deja de ser RRPP, deja de valer; si vuelve, es el mismo.
3. **Entrega por fecha:** Panel → Eventos → una fecha → **Cortesías (RRPP)**: cada organizador ve por defecto su grupo y con **Entregar QRs** le da los suyos a quienes hicieron la primera difusión (siempre de a uno): una ventana pregunta cuántos, con 5 de entrada. Con eso recibe los de invitar (la cantidad cuenta el suyo), que puede ver y transferir. La cantidad se puede cambiar después; al quitárselos, el suyo queda. Le llega un mail con los que tiene y su QR (también se le puede avisar por WhatsApp).
4. **Cupo y tope:** la ventana arranca en `events.rrpp_invite_quota` (5, incluye el suyo) y la cantidad entregada a cada uno queda en `rrpp_event_access.quota`. La fecha tiene un **tope total** de QR sin cargo (`events.rrpp_total_cap`, 1000), que comparten los RRPP (invitados y pases) y las entradas canjeadas con puntos: al llegar, nadie puede regalar ni canjear más. Los QR de los organizadores no tienen límite ni cuentan para el tope. Todo se valida en la base al entregarlos, con bloqueo por fecha: si no alcanza, no se entrega ninguno.
5. **Ver o transferir:** el RRPP ve todos sus QR en **/rrpp**; en Mi cuenta y al abrir el suyo ve también los que le quedan para transferir. El suyo es intransferible (azul en la puerta); los demás son invitaciones con la Cortesía General (verdes) y sirven aunque no los transfiera. Al transferir uno con nombre y email, el QR cambia, le llega a la otra persona por mail y a su cuenta (si no tiene, se le crea), y sigue contando como invitado del RRPP. En el momento lo puede mandar por WhatsApp. Si después lo anula, el QR vuelve a él y a la otra persona se le avisa por mail.
6. **Cortesías:** cada fecha nace con Cortesía General y Cortesía +25 (hasta las 2:30, después multa de $5.000; se cambia en Tickets). el organizador elige cuántos QR (hasta 20) y salen todos en un mail. Una persona puede tener más de uno, y transferirlos desde Mi cuenta.
7. **Control:** Panel → Eventos → una fecha → **Vendidas y cortesías**: todos los QR de la fecha, con búsqueda, filtro (compras / cortesías / invitados de RRPP / pases de RRPP / canjeadas con puntos / un RRPP) y anulación.

**Inscripción por link:** Panel → RRPP → *Copiar link* da el link secreto de cada organizador (`/sumate/<código>`, tabla `rrpp_links`). La persona entra o crea su cuenta, completa nombre, celular e Instagram (`profiles.instagram`) y queda como RRPP a su cargo, sin QR hasta que se los entreguen. *Cambiar link* anula el anterior.

En la web, cada fecha muestra cuántos QR se entregaron ("🔥 N ya tienen su QR", desde 15).

## Puerta (Etapa 3)

1. El organizador asigna el rol **Acreditador** al personal de puerta (Panel → Usuarios) y, cuando se usen, carga las tarjetas de los RRPP (`/panel/tarjetas`, oculto en el menú por ahora: se pueden leer apoyándolas en un Android con Chrome).
2. En la puerta se abre **/panel/puerta** desde el celular (o la app instalada), se elige la fecha y se toca **Escanear QR** (cámara) o **Leer tarjetas NFC** (solo Chrome en Android). También se puede tipear el código.
3. Cada lectura muestra pantalla completa verde (con nombre y sector), **azul si es un RRPP**, **amarilla si llegó tarde y hay que cobrarle la multa** (también sin internet; no se cierra sola: «Pagó, que pase» o «No paga, no entra»), o roja con el motivo: ya usado (y a qué hora), otra fecha, anulado, QR no válido, tarjeta bloqueada / sin asignar / no reconocida, o ya ingresó esta noche.
4. Un **QR de canje** pone la pantalla color arena con el premio para entregar. No cuenta como ingreso. Si no corresponde, sale en rojo con el motivo: ya entregado (y a qué hora), fuera de horario, anulado o no se retira en la puerta.
5. Los QR son de un solo uso. Las tarjetas entran una vez por noche (anti-passback). Cada ingreso queda registrado como asistencia, que es la base de los puntos (Etapa 4).

### Cómo valida (y por qué no se traba)

- **Con conexión manda la base**: es la única que sabe lo que leyeron los otros celulares, así que un QR leído a la vez en dos celulares entra una sola vez. Si se demora, el celular repite la misma pregunta (mismo identificador) y a los 1,5 s decide solo.
- **Sin conexión decide el celular** con la lista de la fecha, que baja al abrir la puerta y se actualiza cada 4 segundos. Los códigos van cifrados en un solo sentido y no incluye mails. Los ingresos quedan guardados en el celular y se mandan solos cuando vuelve la señal.
- **Si la respuesta llega tarde** y la persona ya se había apartado, no aparece un verde encima de otra: queda el aviso "Ya puede pasar: nombre", con el botón *Pasó*.
- **Deshacer** un ingreso: el acreditador puede una vez por entrada y hasta 10 minutos después; el organizador, siempre. Queda anotado en el resumen de la fecha con el nombre de quien lo hizo.
- **La sesión** de la puerta se renueva sola y con tiempo (`session.ts`). Si igual se vence, el celular avisa y sigue validando con la lista.
- **Copia vieja**: si con mala señal se abre una copia guardada que no trae la fecha de hoy, la puerta se recarga sola apenas baja la nueva (aunque esté la cámara abierta).
- **Salir** no funciona sin internet: borraría la lista y ese celular dejaría de validar.
- **Límite conocido**: dos celulares sin conexión al mismo tiempo no se pueden avisar entre ellos. Si un QR entra en los dos, sale un aviso en la puerta y en el resumen de la fecha. Se evita usando dos conexiones distintas (wifi y datos).
- **Fuera de la noche** (antes de las 6 h previas o después de las 4 h posteriores) las lecturas son de prueba: dicen si el QR vale y no lo gastan.
- La página de la puerta y el QR de cada invitado abren sin internet (`public/sw.js`).
- Archivos: `puerta/engine.ts` (decisiones), `store.ts` (lo guardado en el celular), `scanner.ts` (cámara), `session.ts` (sesión y llamadas a la base), `DoorApp.tsx` (pantalla).

### Antes de cada noche

1. No publicar cambios desde 48 h antes.
2. Cuatro celulares para escanear, uno para problemas y uno de repuesto, con cargador.
3. Abrir la puerta en cada uno **con internet**, permitir la cámara y mirar que diga "En línea" con la cantidad de QR.
4. Leer un QR de prueba en dos celulares.
5. Dejar impresa la lista: Panel → la fecha → Resumen → *Imprimir la lista*.

## Puntos y premios (RIO REWARDS)

Las reglas, los premios y las decisiones tomadas están en [RIO-REWARDS.md](RIO-REWARDS.md). Lo técnico:

- **Cuánto suma cada acción** está en `points_rules` (una sola fila, se edita en Panel → Puntos → Reglas) y vale igual para todos los eventos: `events.attendance_points` ya no se usa. Cada movimiento queda en `points_ledger`, con índices únicos para que nada sume dos veces.
- **Asistencia y rachas** las suma un trigger sobre `attendances`, así que valen para QR y tarjetas. Van a la temporada del evento (si no tiene, la que incluye su fecha, o la actual). Un invitado que entró con QR **sin cuenta** las recibe cuando se registra con el email de la invitación. La puerta muestra los puntos que sumó al validar.
- **Ranking único**, sin ligas, con nombre completo y los puntos ganados en la temporada. Canjear no baja el puesto. El personal (organizador, puerta, barra) no compite; los RRPP sí. A igual puntaje va primero quien llegó antes a ese total.
- **Canjes** (`reward_redemptions`): los de retiro generan un QR `/canje/<código>` que se entrega en la puerta con `deliver_reward`. Horario, cupo, stock y saldo se validan en la base.
- **Movimientos a mano:** en Panel → Puntos, en cada persona, se carga un bonus o un **ajuste** (+/-, con nota). Los movimientos no se borran: se corrigen con otro en sentido contrario.

## Venta de entradas (Mercado Pago)

**Cómo funciona**
1. **Panel → Eventos → una fecha → Tickets:** cada ticket se vende online si tiene precio. Encima se suma el cargo por servicio de la fecha (5 %), y activar el **ticket amigo** le da a ese ticket un link secreto (`/amigos/<código>`) para comprarlo con descuento: no aparece en la web, se copia desde el panel y «Cambiar link» anula el anterior. Se carga el precio, el cupo online (vacío = sin límite) y, opcional, cuándo empieza y termina la venta (si no, hasta 4 h después de que empieza la fecha).
2. **En la página de la fecha** aparece "Entradas": el cliente (con cuenta) elige tickets y cantidades (hasta 6), se le **reservan 15 minutos** y paga en Mercado Pago (Checkout Pro: tarjeta o dinero en cuenta; sin efectivo, porque se acredita tarde).
3. Al aprobarse el pago, los QR aparecen en **Mi cuenta** (y en `/compra/<id>`, la pantalla a la que vuelve desde Mercado Pago). Cada entrada se puede **pasar a otra persona** por email (se le crea la cuenta si no tiene; el código del QR cambia).
4. **Vendidas y cortesías** (y el Resumen) muestran lo recaudado, vendidas por sector y las compras. Desde ahí se puede **devolver** una compra (Mercado Pago devuelve la plata y los QR sin usar se anulan) o volver a consultar un pago.

**Seguridad:** las credenciales viven solo en los secretos de Supabase (Edge Function `pagos`). El precio y el total se calculan en la base, nunca en el navegador. Ante cada aviso de Mercado Pago se consulta el pago en su API con nuestro token (fuente de verdad) y se aplica con `apply_mp_payment`, que es idempotente y verifica monto y moneda: un aviso falso no puede emitir entradas. La firma de los avisos se controla y, si no coincide, queda en los logs (suele ser la clave mal cargada) pero el pago se aplica igual, para que nadie se quede sin sus QR. Si un aviso no llega, el pago se aplica igual cuando el cliente vuelve a la web, cuando abre Mi cuenta o con "Revisar pago" en el panel.

**Modo prueba:** con `MP_TEST_MODE=true`, o si el token es de una cuenta de prueba (se consulta a Mercado Pago), solo compran los organizadores. Las tarjetas de prueba son públicas y cada compra emite un QR válido.

**Configuración:** paso a paso en [MERCADO-PAGO.md](MERCADO-PAGO.md). Avisos (webhooks): `https://xupmwmmfdlumlvukoafa.supabase.co/functions/v1/pagos/webhook`, evento Pagos. Si un pago no aparece: Supabase → Edge Functions → `pagos` → **Logs**.

## Configuración de Auth (una vez, en el dashboard de Supabase)

1. **Registro sin fricción:** Authentication → Sign In / Providers → Email → desactivar *Confirm email*.
2. **URLs:** Authentication → URL Configuration → Site URL = `https://rioviernes.com.ar` y en Redirect URLs agregar `https://rioviernes.com.ar/**`, `https://admin.rioviernes.com.ar/**`, `https://rio-pass.vercel.app/**` y `http://localhost:3000/**` (los links de los mails vuelven a `/auth/confirm?next=…`).
3. **Mails (obligatorio para "¿Olvidaste tu contraseña?"):** el servidor de mail que trae Supabase solo manda a los miembros del equipo del proyecto y unos pocos por hora, así que a los clientes no les llega. Configurar SMTP propio, por ejemplo con [Resend](https://resend.com) (gratis hasta 3000 mails/mes):
   1. Crear la cuenta en Resend, verificar un dominio (o usar el de prueba) y crear una API key.
   2. Supabase → Authentication → Emails → SMTP Settings → *Enable custom SMTP*: host `smtp.resend.com`, puerto `465`, usuario `resend`, contraseña = la API key, remitente `Rio <no-responder@tu-dominio>`.
   3. En Authentication → Rate Limits subir el límite de mails por hora (por ejemplo a 100).
   4. Opcional: traducir la plantilla *Reset password* (Authentication → Emails → Templates).
4. **Teléfono:** el login por SMS requiere un proveedor pago (Twilio, etc.). Por ahora el celular es un dato del perfil y el login es por email.
5. **Opcional:** activar *Leaked password protection* (Authentication → Policies) si el plan lo permite.

## Primer organizador

Registrate en la web y, en el SQL Editor de Supabase:

```sql
insert into public.user_roles (user_id, role)
select id, 'organizador' from auth.users where email = 'TU_EMAIL@ejemplo.com'
on conflict do nothing;
```

Entrá a **/panel** (o desde Mi cuenta → *Abrir el panel de Rio*). Desde ahí se asignan los demás roles.

## Fechas secretas

Al crear o editar una fecha, **Fecha secreta** la bloquea en la web: se ve como «Fecha secreta» con un candado, el día, la hora, el lugar y una pista opcional, y se pueden sacar QR igual. El nombre, la descripción y el flyer reales se guardan en `event_secrets`, que solo leen los organizadores (RLS), así que no se filtran ni por la API pública; la base además impide que una fecha bloqueada tenga nombre, descripción o flyer públicos. El slug tampoco delata nada (`fecha-AAAA-MM-DD`).

Para mostrarla: **Revelar** en el panel (función `reveal_event`, pasa todo a la fecha en una sola transacción) o destildar la opción en Editar. El link de la fecha no cambia.

## Ingreso con Google

Con Google activado en Supabase, `/ingresar`, `/registro` y `/activar` muestran **Continuar con Google** primero (sin contraseña ni mail de confirmación) y el formulario de email queda plegado abajo. Dentro de Instagram, Facebook o TikTok Google no deja iniciar sesión: ahí se muestra el formulario de email y un aviso para abrir la página en Chrome o Safari. Mientras no esté activado, el botón no aparece (se consulta `/auth/v1/settings`). Si alguien entra con Google usando el mismo email de una cuenta que ya tenía, Supabase las une: conserva sus QR, puntos y roles.

Configuración (una sola vez, con la cuenta de Google de Rio):

1. [Google Cloud Console](https://console.cloud.google.com/) → crear un proyecto (por ejemplo "Rio Pass").
2. *APIs y servicios → Pantalla de consentimiento de OAuth*: tipo **Externo**, nombre "Rio Pass" y email de soporte. Sin logo (si se sube uno, Google pide verificar la marca antes de publicar). Dominios autorizados: `xupmwmmfdlumlvukoafa.supabase.co` y `rio-pass.vercel.app` (completos: `supabase.co` y `vercel.app` solos no los acepta). Ámbitos: `email`, `profile`, `openid`. Después **Publicar la app** (si queda "En prueba", solo pueden entrar los emails de prueba).
3. *Credenciales → Crear credenciales → ID de cliente de OAuth* → **Aplicación web**:
   - Orígenes autorizados de JavaScript: `https://rio-pass.vercel.app`
   - URI de redireccionamiento autorizados: `https://xupmwmmfdlumlvukoafa.supabase.co/auth/v1/callback`
4. Copiar el **ID de cliente** y el **Secreto**.
5. Supabase → *Authentication → Sign In / Providers → Google*: activar, pegar ID y secreto, guardar.
6. Supabase → *Authentication → URL Configuration*: en Redirect URLs tiene que estar `https://rio-pass.vercel.app/**` (ya está).

En un par de minutos el botón aparece solo en la web. Google muestra "continuar a xupmwmmfdlumlvukoafa.supabase.co"; para que diga el dominio de Rio hace falta un dominio propio en Supabase (plan pago).

## Diseño ("Rio de noche, como afiche")

- **Tipografías:** Cormorant Garamond (la serif del logo) en tamaños monumentales y en *itálica* para acentuar palabras; Archivo para texto, con las etiquetas angostas (`font-stretch`) como en un afiche.
- **Paleta** (`:root` en `globals.css`): pizarra `#2B3A3F` (marca), noche `#1B2629` (bandas de contraste), hueso `#F1ECE3` (secciones claras, entradas de papel) y un solo acento, arena `#E2C58C`, usado con moderación.
- **Recursos:** grano de película sutil, la línea del río (`components/RiverLine`), marquesina de fechas (`components/Marquee`), la próxima fecha como afiche con marco de papel, agenda editorial con índices y filetes, QR como entrada con troquel y pie con el logo gigante recortado.
- **Movimiento:** entrada escalonada en la primera pantalla y aparición al scrollear solo con CSS (`animation-timeline: view()`, sin librerías). Todo se apaga con "reducir movimiento".

## Detalles de UX

- **Vista previa en WhatsApp:** cada link (home, evento, QR) tiene una imagen 1200×630 generada en el servidor (`opengraph-image.tsx` + `lib/og.tsx`) con el flyer pasado a JPEG (los flyers se guardan en WebP y el generador no los lee).
- **App instalable:** `app/manifest.ts` (Rio Pass) y `public/puerta.webmanifest` (Rio Puerta, abre directo en la puerta; `/puerta` redirige a `/panel/puerta`). En Android: menú de Chrome → *Agregar a pantalla de inicio*; en iPhone: Compartir → *Agregar a inicio*.
- **Puerta:** buscar invitados por nombre (en la lista del celular, sin acentos ni mayúsculas) para dar ingreso sin el QR, y aviso si la fecha elegida no es la de hoy.
- **Avisos "✓ Listo"** en las acciones del panel (`components/ActionForm` + `components/Toast`).

## Deploy (Vercel)

Producción: **https://rioviernes.com.ar** (panel y puerta en **https://admin.rioviernes.com.ar**; `rio-pass.vercel.app` sigue andando por los QR ya mandados) (proyecto `rio-pass` en Vercel, funciones en São Paulo `gru1` junto a la base de datos, ver `vercel.json`).

1. En [vercel.com/new](https://vercel.com/new), importar el repo `sebarabbia/rio-pass` (rama `main`) y tocar **Deploy**. No hace falta cargar variables: la URL y la publishable key de Supabase son públicas y están en `src/lib/supabase/config.ts` (se pueden pisar con `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`).
2. `NEXT_PUBLIC_SITE_URL=https://rioviernes.com.ar`: la dirección de los links y los QR. Las funciones de Supabase usan la misma en el secreto `SITE_URL`.
3. En Supabase → Authentication → URL Configuration: Site URL = la URL de Vercel, y agregar `<url>/auth/confirm` a Redirect URLs.

**Panel en su propia dirección (activo desde el 28/12/2026):** con `ADMIN_HOST=admin.<dominio>` y `NEXT_PUBLIC_SITE_URL=https://<dominio>`, el panel y la puerta viven en `admin.<dominio>/panel/...` (`src/lib/admin-host.ts`). Ahí, `/` abre el panel, `/puerta` la puerta y cualquier otra dirección va al sitio; `/panel` en el sitio lleva a admin. En las demás direcciones (`rio-pass.vercel.app`, localhost) `/panel` sigue andando, como respaldo. Sin `ADMIN_HOST` no cambia nada. Para activarlo: agregar `admin.<dominio>` al mismo proyecto de Vercel, cargar las dos variables, volver a publicar y sumar `https://admin.<dominio>/auth/confirm` a las Redirect URLs de Supabase. En admin se ingresa aparte, y la app de la puerta se instala de nuevo desde ahí.

Cada push a `main` se publica solo. La demo NFC sigue en GitHub Pages, servida desde `docs/`.

**Edge Functions (Supabase):** `pagos` y `cuentas` verifican la sesión por dentro (el webhook de Mercado Pago llega sin sesión), así que se publican sin la verificación de JWT de Supabase. `supabase/config.toml` ya lo indica; con la CLI:

```bash
supabase functions deploy pagos --no-verify-jwt --project-ref xupmwmmfdlumlvukoafa
```

**Orden al publicar un cambio que toca la base y los pagos:** primero las Edge Functions, después la migración y al final la web.

Si se publica con la verificación activada, Mercado Pago recibe 401 y los pagos solo se aplican cuando el cliente vuelve a la web.

**¿Alcanzan los planes gratis?** Cuenta hecha el 23/12/2026 con lo medido en la web y la puerta, para un mes con 2 fechas de 2000 personas (todas compran) y 12.000 visitantes más que solo miran:

| Tope del mes | Se usa | De |
|---|---|---|
| Vercel: pedidos | 632.000 | 1.000.000 |
| Vercel: transferencia | 9 GB | 100 GB |
| Vercel: CPU | 1 a 2 h | 4 h |
| Supabase: datos | 1,2 GB | 5 GB |
| Supabase: imágenes | 3,2 GB | 5 GB |
| Supabase: base (toda la temporada) | 50 MB | 500 MB |
| Supabase: usuarios | 6.000 | 50.000 |
| Gmail: mails por día | según la venta | 500 |

Lo que cuida esos números: los links bajan la página de destino recién al tocarlos (`components/Link.tsx`), las páginas públicas salen de la caché y las fotos se achican antes de subirlas (`lib/image.ts`). Si se pasa el tope de Vercel o el de datos de Supabase no se cobra: se corta. Mirar el uso en los dos paneles antes de cada fecha. El plan gratis de Vercel (Hobby) no permite uso comercial, así que antes de vender al público hay que mudar la web o pasar a Pro.

**Que la base no se pause:** en el plan gratis, Supabase pausa el proyecto después de 7 días sin uso (la web sigue mostrando la portada, pero no anda el login, los QR ni la puerta). Un cron de Vercel (`vercel.json`) llama cuatro veces por día a `/api/keepalive`, que hace una consulta pública y la mantiene activa. Si igual se pausa: Supabase → proyecto `rio-pass` → *Restore*. El plan gratis permite 2 proyectos activos por persona; con el plan Pro no se pausa nunca.
