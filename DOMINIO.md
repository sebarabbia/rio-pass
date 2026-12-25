# Conectar rioviernes.com.ar

La web sigue andando en la dirección actual mientras hacés todo esto. No se corta nada.

- **Cuánto cuesta:** conectar el dominio es gratis. Pasarlo a tu nombre cuesta $8.500 (valor de NIC al 25/12/2026).
- **Qué necesitás:** el Google de Rio y a la persona que compró el dominio, con unos minutos libres.
- **Orden:** seguilo tal cual. Si se carga NIC antes que Cloudflare, hay que hacerlo dos veces.

Los nombres de los botones salen de las páginas oficiales. Si en tu pantalla algo se llama distinto, mandame una captura.

---

## Parte 1: Cloudflare (vos, 10 minutos)

1. Abrí una ventana de incógnito y entrá con el **Google de Rio**, no con el tuyo.
2. En esa ventana, entrá a <https://dash.cloudflare.com/sign-up> y elegí **continuar con Google**. Se crea una cuenta nueva y separada de la tuya.
3. Activá el segundo factor: **Profile → Authentication → Two-Factor Authentication → Set up**. Guardá los códigos de respaldo.
4. Entrá a **Domains → Onboard a domain**, escribí `rioviernes.com.ar` (sin www) y tocá **Continue**.
5. Elegí el plan **Free**.
6. Te muestra los registros. Es normal que no haya ninguno. Agregá estos dos con **Add record**:

   | Type | Name | Valor | Proxy status |
   | --- | --- | --- | --- |
   | `A` | `@` | `76.76.21.21` | **DNS only** (nube gris) |
   | `CNAME` | `www` | `cname.vercel-dns.com` | **DNS only** (nube gris) |

   La nube tiene que quedar **gris**, no naranja.
7. Cloudflare te da **dos nameservers**: dos direcciones que terminan en `.ns.cloudflare.com`. Copialos. Si los perdés, están en **Overview**.

**Si en el paso 4 da error** (puede pasar porque el dominio es nuevo y todavía no apunta a nada), frená ahí y mandame una captura. Hay otro camino.

**Pasame los dos nameservers.** No son secretos. Así reviso todo y preparo la web antes de que alguien toque NIC.

## Parte 2: NIC Argentina (la persona que compró el dominio, 5 minutos)

Lo hace esa persona, desde su computadora y con su propia clave. **No le pidas la Clave Fiscal:** mandale los dos nameservers por WhatsApp.

1. Entrar a <https://nic.ar> → **INGRESO** → **N° de CUIT/CUIL y Clave Fiscal** (nivel 2 o más).
2. En la lista de dominios, en `rioviernes.com.ar`, tocar **Delegar**. No tocar "Autodelegar".
3. **Agregar una nueva delegación**, pegar el primer nameserver y **Guardar**. Repetir con el segundo.
4. Si había otros cargados, sacarlos. Tienen que quedar solo los dos de Cloudflare.
5. Tocar **Ejecutar Cambios**. Sin este paso no se guarda.

Puede tardar hasta 24 horas. Cloudflare te avisa por mail cuando el dominio está activo (**Active**).

## Parte 3: avisame

Cuando esté **Active**, decime y yo me ocupo de:

- sumar el dominio a la web, con y sin www, y revisar que tenga el candadito (HTTPS);
- cambiar la dirección en los QR, los mails y la vuelta de Mercado Pago;
- mantener viva la dirección vieja, para que los QR ya enviados sigan abriendo.

A vos te queda un cambio en Supabase, en [URL Configuration](https://supabase.com/dashboard/project/xupmwmmfdlumlvukoafa/auth/url-configuration):

1. **Redirect URLs → Add URL:** agregá `https://rioviernes.com.ar/**` y `https://www.rioviernes.com.ar/**`. No borres las que ya están.
2. **Site URL:** poné `https://rioviernes.com.ar`. Hacelo recién cuando te confirme que el dominio abre la web.

Con el cambio, todos tienen que volver a ingresar una vez, también los celulares de la puerta.

## Parte 4: pasar el dominio a tu nombre

Hacelo cuando la web ya abra en `rioviernes.com.ar`. Para NIC, el dueño es quien figura como titular: es quien puede moverlo, transferirlo o dejarlo vencer. NIC dice que al transferirlo la web no se corta.

**Antes, vos:** necesitás CUIT o CUIL y Clave Fiscal nivel 2. Entrá una vez a [Trámites a Distancia](https://tramitesadistancia.gob.ar) y confirmá tus datos. Si no lo hacés, a la otra persona no la deja transferir.

**La persona que lo compró:**

1. Entrar a <https://nic.ar> como en la Parte 2.
2. En el dominio, tocar **Transferir**.
3. Escribir tu CUIT/CUIL, revisarlo número por número y tocar **Ejecutar**.
4. Avisarte en el momento.

**Vos, dentro de los 4 días corridos:**

1. Entrá a Trámites a Distancia → **Mis Trámites → Tareas pendientes**.
2. En los tres puntos del trámite, tocá **Aceptar Transferencia**.
3. Revisá tus datos y tocá **Confirmar Trámite**.
4. Pagá los $8.500. Con tarjeta o PagoMisCuentas se acredita en hasta 24 horas.

Tu nombre y tu CUIT quedan visibles en el registro público del dominio. Es así para todos los `.com.ar`.

---

## Para no olvidarse

- **Vence el 24/12/2027.** Si lo transferís, la fecha puede cambiar: miralo en <https://nic.ar/whois>. Se renueva todos los años y no encontré renovación automática. Poné un recordatorio un mes antes.
- **Si se vence,** la web sigue 30 días, después se apaga, y a los 45 días lo puede registrar cualquiera.
- **No cambies nada de esto cerca de una fecha.**
- **Si Cloudflare te sugiere activar DNSSEC,** ignoralo.
- **Si NIC se traba:** (11) 5235-1160, de lunes a viernes de 9 a 13. Conviene que llame quien figura como titular.
