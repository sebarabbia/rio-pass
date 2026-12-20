# Ingreso con Google: lo que tenés que hacer vos

La web ya está preparada para Google. Supabase ya tiene cargada la dirección de la web, así que vuelve bien después de elegir la cuenta. Apenas actives Google en Supabase, el botón **Continuar con Google** aparece solo en *Ingresar* y *Crear cuenta*, sin volver a publicar.

Solo falta lo que necesita **tu** cuenta y una **clave secreta**. Eso no lo puedo hacer yo. Son 2 partes y te llevan unos 10 minutos.

---

## Parte 1: Google Cloud (crear el "cliente" de Google)

Hacelo con la cuenta de Google de Rio, la que quieras que figure como dueña.

1. Entrá a <https://console.cloud.google.com/>. Arriba a la izquierda, en el selector de proyectos, tocá **Proyecto nuevo**. Nombre: `Rio`. Tocá **Crear** y dejalo seleccionado.
2. En el buscador de arriba escribí **Google Auth Platform**, entrá y tocá **Comenzar** (*Get started*):
   - **Nombre de la app:** `Rio`
   - **Email de asistencia:** tu email
   - **Público:** **Externo**
   - **Información de contacto:** tu email
   - Aceptá y tocá **Crear**.
3. En el menú de la izquierda, **Clientes** → **Crear cliente**:
   - **Tipo de aplicación:** **Aplicación web**
   - **Nombre:** `Rio web`
   - **URI de redireccionamiento autorizados** → **Agregar URI** y pegá exactamente esto:
     ```
     https://xupmwmmfdlumlvukoafa.supabase.co/auth/v1/callback
     ```
   - Tocá **Crear**.
4. Te muestra un **ID de cliente** y un **Secreto del cliente**. Dejá esa ventana abierta: los pegás en la Parte 2.
5. En el menú de la izquierda, **Público** → **Publicar app** → **Confirmar**. Si queda "En prueba", solo pueden entrar los emails que cargues como prueba.

No subas logo. Si subís uno, Google pide verificar la marca y eso puede tardar días.

## Parte 2: Supabase (activar Google)

1. Entrá a <https://supabase.com/dashboard/project/xupmwmmfdlumlvukoafa/auth/providers>.
2. Buscá **Google** en la lista y abrilo.
3. Activá **Enable Sign in with Google**.
4. Pegá el **ID de cliente** en *Client IDs* y el **Secreto del cliente** en *Client Secret (for OAuth)*.
5. Tocá **Save**.

## Listo

Avisame cuando termines. Yo me fijo que aparezca el botón y pruebo el ingreso de punta a punta.

---

**Si alguien ya tenía cuenta con el mismo email:** al entrar con Google se une a esa cuenta. Conserva sus QR, sus puntos y su perfil (RRPP, organizador).

**Con el dominio rioviernes.com:** cuando lo compres, avisame. Hay que sumarlo en Supabase, que es un paso corto. En Google no hay que cambiar nada.
