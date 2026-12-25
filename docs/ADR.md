# Registro de Decisiones Arquitectónicas (ADR) – TeleCloud

## ADR-001: Uso de `teleproto` en lugar del paquete original `telegram` (GramJS)
- **Estado:** Aceptada
- **Contexto:** El paquete npm original de GramJS (`telegram@2.26.22`) se encuentra archivado y sin mantenimiento activo.
- **Decisión:** Adoptar **`teleproto`** (`^1.237.0`), el sucesor/fork oficial mantenido activamente en TypeScript de GramJS.
- **Consecuencias:** Mantiene compatibilidad idiomática con `TelegramClient`, `StringSession`, `Api`, `sendFile` y `iterDownload`, con actualizaciones recientes de capa MTProto y mejor compatibilidad con Node.js 22/24.

## ADR-002: Uso de `bcryptjs` para hashing de contraseñas
- **Estado:** Aceptada
- **Contexto:** Los requisitos solicitan Argon2id o bcrypt y compatibilidad directa en Windows 10/11 y Docker Alpine.
- **Decisión:** Utilizar `bcryptjs` con factor de costo 12.
- **Consecuencias:** Cero dependencias nativas de compilación C++ (`node-gyp`) en Windows 10/11 y Linux Alpine, garantizando despliegues reproducibles y alta resistencia frente a ataques de fuerza bruta.

## ADR-003: Separación de `files` y `storage_objects` con `ref_count`
- **Estado:** Aceptada
- **Contexto:** Mover, renombrar o copiar archivos en Telegram no debe re-subir el binario, y eliminar una copia lógica no debe destruir el archivo mientras otras referencias sigan activas.
- **Decisión:** Modelar `storage_objects` como referencia física única con `ref_count` y hash SHA-256, y `files` como entradas virtuales del usuario.
- **Consecuencias:** Permite copias instantáneas, deduplicación automática y borrado remoto seguro solo cuando `ref_count === 0`.

## ADR-004: Interfaz `StorageProvider` y proveedor simulado `LocalMockStorageProvider`
- **Estado:** Aceptada
- **Contexto:** La aplicación debe poder evolucionar hacia múltiples proveedores (S3, B2, etc.) y jamás debe simular falsamente una conexión exitosa con Telegram cuando no existen credenciales.
- **Decisión:** Abstraer el almacenamiento detrás de `StorageProvider` con dos implementaciones: `TelegramStorageProvider` y `LocalMockStorageProvider` (explícitamente etiquetado como simulado en API y UI).
- **Consecuencias:** Facilita pruebas automatizadas deterministas, desarrollo local sin exponer cuentas personales y portabilidad futura multi-proveedor.

## ADR-005: Esquema principal MySQL 8.4 + esquema de paridad SQLite para pruebas/CI
- **Estado:** Aceptada
- **Contexto:** Producción y Docker utilizan MySQL 8.4 con Prisma ORM (`schema.prisma` y migraciones SQL). En entornos CI o desarrollo sin servicio MySQL activo es necesario ejecutar pruebas de integración reales.
- **Decisión:** Mantener `prisma/schema.prisma` (MySQL 8.4) y `prisma/migrations/` como fuente oficial de producción y Docker, acompañados de `prisma/schema.sqlite.prisma` en paridad 1:1 exclusivamente para pruebas automatizadas y desarrollo sin servidor MySQL.
- **Consecuencias:** Permite ejecutar el 100% de las pruebas de integración con Prisma real en cualquier máquina Windows/Linux sin perder compatibilidad estricta con MySQL 8.4.

## ADR-006: Seguridad de cookies `HttpOnly` + Double-Submit CSRF
- **Estado:** Aceptada
- **Contexto:** Almacenar JWT en `localStorage` expone la sesión ante XSS.
- **Decisión:** Emitir Access/Refresh JWT en cookies `HttpOnly`, `SameSite=Lax` y proteger métodos mutadores con token CSRF double-submit (`X-CSRF-Token`).
- **Consecuencias:** Mitiga robo de tokens vía XSS y protege contra CSRF en navegación con cookies.
