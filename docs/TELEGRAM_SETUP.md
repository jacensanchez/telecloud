# Manual de Configuración de Telegram (MTProto)

TeleCloud utiliza la **API oficial de Telegram (MTProto)** mediante `teleproto`, lo que te permite usar tu cuenta personal y un canal privado dedicado como repositorio remoto conservando la calidad original de tus archivos.

---

## 1. Obtener `API_ID` y `API_HASH`

1. Abre https://my.telegram.org en tu navegador.
2. Inicia sesión con tu número telefónico de Telegram (recibirás un código de confirmación dentro de la aplicación oficial de Telegram).
3. Entra en **API development tools**.
4. Crea una nueva aplicación con los datos de tu proyecto personal (por ejemplo, título `TeleCloud Personal`, plataforma `Web`).
5. Copia el valor numérico **App `api_id`** y la cadena **App `api_hash`**.

> **Importante:** Nunca compartas ni subas `TELEGRAM_API_HASH` a repositorios públicos ni al código del frontend. TeleCloud mantiene estas credenciales estrictamente en el servidor backend.

---

## 2. Configurar las credenciales en TeleCloud

Agrega los valores a tu archivo `.env` en la raíz del proyecto:

```env
TELEGRAM_API_ID=12345678
TELEGRAM_API_HASH=0123456789abcdef0123456789abcdef
STORAGE_MODE=auto
```

Reinicia el servidor backend para cargar las credenciales.

---

## 3. Vincular tu cuenta desde la interfaz web

1. Inicia sesión en TeleCloud y ve a **Configuración** en la barra lateral izquierda.
2. En la tarjeta **Integración con Telegram (MTProto)**, ingresa tu número telefónico en formato internacional (ej. `+573001234567`) y haz clic en **Enviar código de inicio de sesión**.
3. Introduce el código recibido en tu aplicación de Telegram.
4. Si tienes **verificación en dos pasos (2FA)** activada, TeleCloud te solicitará la contraseña 2FA para realizar la prueba criptográfica SRP en memoria. **Nunca se guarda en base de datos ni en logs.**
5. Una vez conectada tu cuenta, crea un **canal privado dedicado** (ej. `TeleCloud Storage`) o selecciona uno existente.

---

## 4. Buenas prácticas y límites vigentes

- **Tamaño máximo por archivo:** 2 GB en cuentas estándar y 4 GB en Telegram Premium.
- **Calidad original:** TeleCloud envía fotografías y videos como documentos (`forceDocument: true`) para impedir la recompresión.
- **Límites de velocidad (`FLOOD_WAIT`):** Evita subir cientos de archivos simultáneamente; mantén la concurrencia entre 2 y 4 transferencias simultáneas en Configuración.
- **Privacidad:** Los canales privados de Telegram no cuentan con cifrado de extremo a extremo (E2EE). No subas contraseñas ni documentos legales críticos sin cifrado previo.
- **Desvinculación:** Puedes revocar y eliminar la sesión cifrada en cualquier momento desde **Configuración → Desvincular Telegram** o desde *Ajustes → Dispositivos* en tu aplicación oficial de Telegram.
