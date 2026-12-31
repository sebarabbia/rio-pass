# Mails con las entradas

Cuando alguien compra, la web le manda un mail con un QR por entrada. También manda los QR de cada invitación (si son varios, todos en un mail), y avisa cuando se devuelve una compra, cuando le pasan una entrada a otra persona, cuando se anula una que le habían pasado y cuando a un RRPP le entregan sus QR para invitar (va también el suyo, que es el mismo toda la temporada). Los de cortesía dicen hasta qué hora valen y la multa. Las mismas entradas quedan en la cuenta de Rio.

## Conectar el Gmail (una sola vez)

### 1. Tener una cuenta de Gmail solo para esto

Creá una cuenta nueva (por ejemplo, algo como `entradas.rio@gmail.com`). No uses tu Gmail personal: los clientes ven esa dirección y te van a responder ahí.

### 2. Activar la verificación en dos pasos

Con esa cuenta abierta, entrá a [Seguridad de tu cuenta de Google](https://myaccount.google.com/security) y activá **Verificación en dos pasos**. Sin esto, Google no deja crear la clave del paso 3.

### 3. Crear una contraseña de aplicación

1. Entrá a [Contraseñas de aplicaciones](https://myaccount.google.com/apppasswords) con esa misma cuenta.
2. Poné de nombre `Rio Pass` y tocá **Crear**.
3. Google muestra 16 letras. Copialas: se ven una sola vez.

### 4. Pegarla en Supabase

Entrá a los [secretos de Supabase](https://supabase.com/dashboard/project/xupmwmmfdlumlvukoafa/functions/secrets) y agregá estos dos:

| Nombre | Valor |
| --- | --- |
| `GMAIL_USER` | la dirección de Gmail completa |
| `GMAIL_APP_PASSWORD` | las 16 letras (con o sin espacios) |

No pegues la clave en ningún chat.

### 5. Probar

Hacé una compra con una cuenta tuya, revisá que llegue el mail y devolvela desde **Vendidas y cortesías**. El aviso "Falta conectar el Gmail" tiene que desaparecer.

## Cosas para saber

- Gmail deja mandar unos 500 mails por día. Si se llega al tope, los que faltan salen solos cuando se libera. Las compras salen primero, y los QR sin cargo (invitaciones, las que se pasan o se anulan, y las entregas a RRPP) usan hasta 350 por día para dejarles lugar.
- Si cambiás la contraseña de esa cuenta de Google, la clave de aplicación deja de servir: hay que repetir los pasos 3 y 4.
- Los mails pueden caer en spam: el de prueba del 23/12/2026 cayó ahí. La página de la compra lo avisa. Con un Gmail nuevo no hay forma de asegurarlo; lo que más ayuda es pasar a un dominio propio.

## Si algo falla

| Qué pasa | Qué hacer |
| --- | --- |
| A alguien no le llegó el mail | Vendidas y cortesías → **Reenviar mail**. Mientras tanto, tiene sus QR en Mi cuenta. |
| Dice "Mail en espera" mucho rato | Revisá los pasos 3 y 4: la clave puede estar mal copiada. |
| Dice "El mail no salió" | Se intentó durante más de un día. Arreglá la clave y tocá **Reenviar mail**. |
| Alguien llega a la puerta sin su QR | En la puerta, **Buscar sin QR**: por nombre, email completo o número de compra. |

## Pasar a un dominio propio

Cuando tengas el dominio, se cambia solo el envío (la función `deliver` en `supabase/functions/mails/index.ts`). Lo demás queda igual.
