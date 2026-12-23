# Mercado Pago: lo que falta para vender entradas

La aplicación **Rio Viernes** ya está creada en Mercado Pago (número 2815815296610218), con los avisos de pago configurados. La función que cobra está publicada y en **modo prueba**: por ahora solo pueden comprar los organizadores, y el resto ve que la venta todavía no está habilitada.

Faltan los pasos que piden tu celular o tus claves.

> **Las claves no se mandan por chat ni por WhatsApp.** Con el Access Token se puede operar sobre tu cuenta de Mercado Pago. Se copian de Mercado Pago y se pegan directo en Supabase.

## Parte 1 · Conectar en modo prueba

### 1. Copiar las dos claves de Mercado Pago

1. Entrá a [Tus integraciones](https://www.mercadopago.com.ar/developers/panel/app) y abrí **Rio Viernes**. Te va a pedir escanear un QR con la app de Mercado Pago.
2. En **Credenciales**, elegí **Prueba** y copiá el **Access Token** (el largo; no la Public Key).
3. En **Webhooks**, copiá la **clave secreta**. La dirección y el evento "Pagos" ya están cargados: no cambies nada.

### 2. Pegarlas en Supabase

1. Abrí [los secretos del proyecto](https://supabase.com/dashboard/project/xupmwmmfdlumlvukoafa/functions/secrets).
2. Agregá estos dos, con el nombre escrito igual:

| Nombre | Valor |
| --- | --- |
| `MP_ACCESS_TOKEN` | el Access Token de prueba |
| `MP_WEBHOOK_SECRET` | la clave secreta de los webhooks |

`MP_TEST_MODE` ya está cargado en `true`. No lo toques todavía.

**Para comprobarlo:** Panel → Eventos → Apertura → **Entradas** tiene que decir "Mercado Pago está en modo prueba".

### 3. Hacer una compra de prueba

1. En Mercado Pago, **Cuentas de prueba**, buscá la cuenta **compradora**: usuario, contraseña y código de verificación.
2. Abrí una ventana de incógnito, entrá a <https://rio-pass.vercel.app> con tu cuenta de organizador y comprá una entrada General para la Apertura.
3. En la pantalla de Mercado Pago, ingresá con la cuenta **compradora de prueba**, nunca con la tuya.
4. Pagá con esta tarjeta de prueba:

| Dato | Valor |
| --- | --- |
| Número | 5031 7557 3453 0604 |
| Vencimiento | 11/30 |
| Código | 123 |
| Titular | `APRO` (aprobado) u `OTHE` (rechazado) |
| DNI | 12345678 |

**Tiene que pasar esto:** volvés a la web, dice que el pago se aprobó, y el QR aparece en Mi cuenta. En el panel, la compra aparece en **Vendidas y cortesías**.

### 4. Devolver la compra de prueba

En **Vendidas y cortesías**, tocá **Devolver**. Así se prueba la devolución y se anula ese QR, que si no serviría para entrar.

**Hacelo antes de la Parte 2:** con las claves reales ya no se puede devolver una compra de prueba.

## Parte 2 · Vender de verdad

1. En **Rio Viernes → Credenciales**, elegí **Producción**. Si te pide activarlas, completá el rubro, la web (`https://rio-pass.vercel.app`) y aceptá los términos.
2. Copiá el **Access Token de producción** y reemplazá con él el valor de `MP_ACCESS_TOKEN` en Supabase.
3. En Supabase, cambiá `MP_TEST_MODE` a `false`, o pedíselo a Claude.
4. Comprobá que en **Entradas** diga "Mercado Pago está conectado".
5. Hacé una compra real con **otra** cuenta de Mercado Pago (no podés pagarte a vos mismo). Revisá que llegue el QR y devolvela desde el panel.

## Antes de abrir la venta

- **Precios:** hoy solo está a la venta la General de la Apertura, a $15.000 y con cupo de 300. El VIP y las demás fechas no tienen precio, así que no se venden online.
- **Comisión y plazo:** Mercado Pago descuenta su comisión de cada venta, y cambia según cuándo quieras recibir la plata. Se elige en tu cuenta, en la sección de costos.
- **Medios de pago:** tarjeta y dinero en cuenta. No hay efectivo (Rapipago, Pago Fácil), porque se acredita tarde y la reserva dura 15 minutos.

## Si algo falla

| Qué ves | Qué hacer |
| --- | --- |
| "Falta conectar Mercado Pago" en el panel | Falta `MP_ACCESS_TOKEN` o el nombre está mal escrito. |
| "Mercado Pago no respondió" | El token está mal copiado. Volvé a pegarlo, sin espacios. |
| "Una de las partes es de prueba" | Estás pagando con tu cuenta real. Usá incógnito y la cuenta compradora de prueba. |
| Se pagó y no aparece el QR | Vendidas y cortesías → **Revisar pago**. |
| "Hiciste varios intentos de compra seguidos" | Son hasta 3 por hora por persona y fecha. Esperá un rato. |
