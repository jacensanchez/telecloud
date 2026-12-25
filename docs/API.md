# Documentación de la API REST – TeleCloud

Cuando el backend está en ejecución, la documentación interactiva **Swagger / OpenAPI 3.0** está disponible en:
- **Swagger UI:** `http://localhost:4000/api/docs`
- **Especificación JSON:** `http://localhost:4000/api/docs/openapi.json`

## Autenticación y CSRF
- Al iniciar sesión (`/api/auth/login`) o registrarse (`/api/auth/register`), el servidor emite:
  - `telecloud_access` (`HttpOnly`, JWT de 2 horas).
  - `telecloud_refresh` (`HttpOnly`, JWT rotativo de 14 días respaldado en `user_sessions`).
  - `telecloud_csrf` (cookie legible por el frontend para enviarla en el encabezado `X-CSRF-Token` en métodos `POST`, `PATCH`, `PUT` y `DELETE`).

## Resumen de endpoints

### Salud del sistema
- `GET /api/health` — Estado del servicio, proveedor de BD y disponibilidad de credenciales de Telegram.

### Autenticación (`/api/auth`)
- `POST /api/auth/register` — Registro de usuario (`name`, `email`, `password`).
- `POST /api/auth/login` — Inicio de sesión.
- `POST /api/auth/refresh` — Rotación de refresh token.
- `POST /api/auth/logout` — Cierre de sesión y revocación del token.
- `GET /api/auth/me` — Usuario actual y preferencias.

### Integración Telegram (`/api/telegram`)
- `GET /api/telegram/status` — Estado real de conexión, proveedor activo (`telegram` o `mock`), límites y aviso E2EE.
- `POST /api/telegram/auth/start` — Inicia login MTProto enviando código al teléfono.
- `POST /api/telegram/auth/verify` — Verifica el código; retorna `requires2FA: true` si la cuenta tiene 2FA.
- `POST /api/telegram/auth/2fa` — Valida contraseña 2FA por SRP (nunca persistida).
- `GET /api/telegram/channels/remote` — Lista canales privados creados por el usuario en Telegram.
- `POST /api/telegram/channels/create` — Crea y activa un canal privado de almacenamiento.
- `POST /api/telegram/channels/select` — Selecciona un canal privado existente como predeterminado.
- `DELETE /api/telegram/unlink` — Desvincula la cuenta (requiere `{ "confirm": true }`).

### Carpetas virtuales (`/api/folders`)
- `GET /api/folders?parentId=root|<uuid>&all=true&trash=true` — Lista carpetas y breadcrumbs.
- `POST /api/folders` — Crea carpeta virtual (`name`, `parentId`).
- `PATCH /api/folders/:id` — Renombra o mueve carpeta (previene movimientos cíclicos).
- `DELETE /api/folders/:id` — Envía a papelera o elimina definitivamente (`?permanent=true&confirm=true`).
- `POST /api/folders/:id/restore` — Restaura carpeta desde la papelera.

### Archivos, vistas previas y multimedia (`/api/files`)
- `GET /api/files` — Consulta paginada con filtros (`folderId`, `category`, `search`, `extension`, `tagId`, `favorites`, `recent`, `trash`, `dateFrom`, `dateTo`, `sortBy`, `sortDir`).
- `POST /api/files/upload` — Subida multipart (`files[]`, `folderId`, `relativePaths` para carpetas).
- `GET /api/files/duplicates` — Agrupa archivos duplicados por hash SHA-256.
- `GET /api/files/media` — Galería cronológica de fotos y videos (`type=photo|video|all`, `favorites`, `dateFrom`, `dateTo`).
- `POST /api/files/batch` — Acciones en lote (`move`, `trash`, `restore`, `favorite`, `unfavorite`, `permanent_delete`).
- `GET /api/files/:id` — Detalles completos del archivo.
- `PATCH /api/files/:id` — Renombrar o mover archivo.
- `POST /api/files/:id/copy` — Copia lógica compartiendo `StorageObject` (`refCount++`).
- `POST /api/files/:id/favorite` — Alternar favorito.
- `POST /api/files/:id/tags` / `DELETE /api/files/:id/tags/:tagId` — Gestionar etiquetas.
- `DELETE /api/files/:id` — Eliminación lógica (papelera).
- `POST /api/files/:id/restore` — Restaurar desde papelera.
- `DELETE /api/files/:id/permanent?confirm=true` — Eliminación definitiva (borra objeto remoto solo si `refCount === 0`).
- `GET /api/files/:id/stream` — Transmisión por streaming con soporte **HTTP Range (`206 Partial Content`)**.
- `GET /api/files/:id/download` — Descarga del archivo original por streaming.
- `GET /api/files/:id/thumbnail` — Miniatura WebP en caché.
- `GET /api/files/:id/preview-text` — Vista previa segura de archivos de texto (hasta 256 KB).

### Álbumes y etiquetas (`/api/albums`, `/api/tags`)
- `GET / POST /api/albums`, `GET / PATCH / DELETE /api/albums/:id`
- `POST /api/albums/:id/files`, `DELETE /api/albums/:id/files/:fileId`
- `GET / POST /api/tags`, `DELETE /api/tags/:id`

### Panel, sincronización, backups y configuración (`/api`)
- `GET /api/dashboard` — Estadísticas verificables y distribución de almacenamiento.
- `GET /api/transfers` — Historial y estado de tareas de subida.
- `GET /api/activity` — Registro de actividad y eventos de seguridad.
- `POST /api/sync/run` y `GET /api/sync/jobs` — Sincronización y reconciliación.
- `GET /api/backup/catalog` y `POST /api/backup/restore` — Exportación y restauración JSON.
- `GET / PATCH /api/settings` y `DELETE /api/settings/cache` — Preferencias y limpieza de caché.
