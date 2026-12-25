# Arquitectura, Viabilidad Técnica y Análisis de Riesgos – TeleCloud

## 1. Viabilidad técnica y condiciones de uso de Telegram

### Protocolo seleccionado: MTProto Core API vs Bot API
- **Bot API estándar** impone límites de 50 MB por subida y 20 MB por descarga, insuficientes para almacenamiento personal de videos y backups.
- **MTProto Core API (cuenta personal)** mediante `API_ID` y `API_HASH` oficiales de `my.telegram.org` permite:
  - Subida de hasta **2 GB por archivo** en cuentas estándar.
  - Subida de hasta **4 GB por archivo** en cuentas **Telegram Premium**.
  - Envío con `forceDocument: true` para evitar la recompresión automática de fotografías y videos.
  - Descarga por fragmentos (`iterDownload` con `offset` alineado a 4096 bytes), haciendo viable el **streaming HTTP con Range Requests (`206 Partial Content`)**.

### Cumplimiento de los Términos de Servicio (ToS) de Telegram
- TeleCloud utiliza exclusivamente las APIs oficiales documentadas por Telegram.
- **No implementa** técnicas de evasión de límites, fragmentación ilegal de archivos para saltar los 2 GB/4 GB, rotación de múltiples cuentas ni automatizaciones de spam/scraping.
- Respeta estrictamente los errores `FLOOD_WAIT_X` aplicando pausas obligatorias y límites de concurrencia configurables.
- **No presenta el almacenamiento como ilimitado ni garantizado**: el panel de inicio solo reporta estadísticas verificables de los archivos indexados por la aplicación.

---

## 2. Riesgos, restricciones y mitigaciones

| Riesgo / Restricción | Impacto | Mitigación implementada en TeleCloud |
|---|---|---|
| **Canales privados sin E2EE** | Telegram cifra en tránsito y reposo en su nube, pero posee las claves del servidor. | Aviso explícito en UI y documentación; arquitectura preparada para cifrado cliente (ver sección 5). |
| **Límites de velocidad (`FLOOD_WAIT`)** | Subidas masivas concurrentes pueden ser pausadas temporalmente por Telegram. | Cola de transferencias con concurrencia configurable (por defecto 3) + backoff automático en `withControlledRetry`. |
| **Eliminación externa en Telegram** | El usuario podría borrar mensajes directamente desde la app de Telegram. | Motor de reconciliación (`syncService`) que marca `syncStatus = missing_remote` sin eliminar silenciosamente los registros en MySQL. |
| **Pérdida de metadatos locales** | Si se pierde MySQL, Telegram no guarda carpetas virtuales ni álbumes. | Exportación y restauración de catálogo JSON + respaldo periódico de MySQL. |
| **Dependencia de credenciales reales** | Sin `API_ID`/`API_HASH` no se puede abrir sesión MTProto real. | Proveedor `LocalMockStorageProvider` claramente identificado como simulado para desarrollo y pruebas. |
| **Consumo de RAM con archivos grandes** | Cargar videos o backups en memoria colapsaría el servidor Node.js. | Subidas con `multer.diskStorage` + hash SHA-256 por streaming + descargas por `Readable` streams y `206 Partial Content`. |

---

## 3. Arquitectura del sistema

```mermaid
flowchart LR
    U[Navegador Web / PWA\nReact + TypeScript + Tailwind] -->|HTTPS + Cookies HttpOnly + CSRF| NX[Nginx / Reverse Proxy]
    NX -->|/api/*| API[Backend Express + TypeScript]
    API --> AUTH[Auth JWT + bcrypt + CSRF]
    API --> FS[File & Media Services\nSharp + Exifr + SHA-256]
    API --> SYNC[Sync & Backup Engine]
    API --> DB[(MySQL 8.4 + Prisma ORM\n16 Entidades)]
    FS --> SM[StorageManager\nInterfaz StorageProvider]
    SYNC --> SM
    SM -->|Credenciales + Cuenta vinculada| TG[TelegramStorageProvider\nteleproto MTProto]
    SM -->|Desarrollo / Sin credenciales| MOCK[LocalMockStorageProvider\nDisco Local Simulado]
    TG <-->|MTProto TCP/TLS| TGCLOUD[(Canal Privado Telegram)]
```

### Abstracción `StorageProvider`
El núcleo de TeleCloud depende exclusivamente de la interfaz [`StorageProvider`](../backend/src/storage/StorageProvider.ts):
- `uploadFile(params)`
- `createReadStream(params)` (con `start` y `end` para HTTP Range)
- `deleteFile(params)`
- `listChannelFiles(...)`
- `checkObjectExists(...)`

Esto permite incorporar en el futuro proveedores como **Amazon S3, Cloudflare R2, Backblaze B2, MinIO o WebDAV** sin alterar las rutas ni la lógica de carpetas, álbumes o vistas previas.

---

## 4. Funcionalidades que requieren credenciales reales de Telegram

| Funcionalidad | Funciona en Modo Simulado Local | Requiere `API_ID` / `API_HASH` y cuenta real |
|---|---|---|
| Registro, login, sesiones, CSRF y aislamiento multiusuario | Sí | No |
| Carpetas virtuales, renombrar, mover, copias lógicas `refCount`, papelera | Sí | No |
| Subida/descarga por streaming, Range Requests `206`, deduplicación SHA-256 | Sí | No |
| Miniaturas WebP, extracción EXIF/GPS, galería cronológica, álbumes, Lightbox | Sí | No |
| Sincronización, reconciliación y exportación/restauración JSON | Sí (sobre canal simulado) | Sí (para canal real de Telegram) |
| Envío de código SMS/App, login 2FA SRP y listado/creación de canales privados en Telegram | No (bloqueado con mensaje claro) | **Sí** |
| Almacenamiento físico en servidores de Telegram (2 GB / 4 GB Premium) | No | **Sí** |

---

## 5. Cifrado del lado del cliente (Diseño avanzado y compromisos)

El esquema de base de datos incluye las columnas `storage_objects.is_encrypted` y `storage_objects.encryption_algo` para habilitar en Fase 5 el cifrado autenticado (AES-256-GCM / XChaCha20-Poly1305) antes de subir bloques a Telegram.

**Implicaciones técnicas documentadas:**
1. **Vistas previas y miniaturas:** El servidor no puede generar miniaturas ni leer EXIF de un archivo ya cifrado en el cliente; las miniaturas cifradas deben generarse en el navegador antes de subir.
2. **Reproducción multimedia y seeking (Range Requests):** Requiere cifrado por fragmentos indexados (ej. bloques de 64 KB con nonces derivados) en lugar de un único flujo continuo para permitir saltos en video.
3. **Recuperación de claves:** Si el usuario pierde su frase maestra / recovery key, los archivos son matemáticamente irrecuperables; se requeriría un kit de recuperación descargable en el alta.
4. **Deduplicación SHA-256:** El cifrado con IV aleatorio produce textos cifrados distintos para archivos idénticos, reduciendo la deduplicación automática (salvo uso de cifrado convergente con compromisos de privacidad).

---

## 6. Preparación para Fase 5 (Evolución futura)
- **PWA:** `manifest.webmanifest` e ícono SVG instalados; listo para añadir Service Worker con estrategia Cache-First para miniaturas.
- **OCR / IA / Búsqueda semántica:** Tabla `files` y `file_tags` listas para añadir una cola asíncrona de extracción de texto y embeddings vectoriales.
- **Enlaces temporales compartidos:** Modelo desacoplado de `files` mediante una futura tabla `share_links` con expiración, contraseña opcional y contador de descargas.
- **Multiusuario:** Todas las consultas ya aplican aislamiento estricto por `userId`.
