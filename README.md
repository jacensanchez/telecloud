# TeleCloud – Personal Cloud Storage

**TeleCloud** es una plataforma web moderna, segura y modular de almacenamiento personal en la nube, inspirada en la experiencia de Google Drive y Google Fotos, que utiliza una cuenta personal de **Telegram (protocolo MTProto)** como repositorio remoto de archivos y **MySQL + Prisma ORM** como catálogo relacional de metadatos, carpetas virtuales, álbumes, etiquetas y control de integridad.

> **Aviso de privacidad y seguridad:** Los canales privados de Telegram emplean cifrado cliente-servidor en la nube de Telegram, pero **no proporcionan cifrado de extremo a extremo (E2EE)**. Para datos altamente sensibles, consulta la sección de cifrado del lado del cliente en [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Características principales

- **Integración oficial con Telegram MTProto (`teleproto`):**
  - Vinculación interactiva mediante número telefónico, código de inicio de sesión y verificación en dos pasos (2FA SRP).
  - Sesiones `StringSession` cifradas en base de datos con **AES-256-GCM** (nunca se exponen al frontend ni se almacenan códigos/contraseñas 2FA).
  - Envío con `forceDocument: true` para conservar fotografías y videos en **calidad original sin compresión**.
  - Streaming por chunks mediante `iterDownload` alineado a 4096 bytes para **HTTP Range Requests (`206 Partial Content`)** sin cargar archivos completos en RAM.
  - Manejo de límites de velocidad (`FLOOD_WAIT`), reintentos controlados y respeto de los límites oficiales (2 GB cuentas estándar / 4 GB Telegram Premium).
  - Modo de **almacenamiento local simulado (`LocalMockStorageProvider`)** claramente identificado cuando no se han configurado credenciales de Telegram.
- **Administrador de archivos estilo Google Drive:**
  - Subida individual, múltiple, arrastrar y soltar y subida de carpetas completas (`webkitRelativePath`).
  - Carpetas virtuales en MySQL (mover o renombrar jamás vuelve a subir archivos a Telegram).
  - Copias lógicas con contador de referencias (`refCount` en `storage_objects`): el archivo remoto solo se elimina cuando `refCount === 0`.
  - Detección de duplicados mediante **hash SHA-256** por streaming y deduplicación opcional.
  - Papelera de reciclaje, restauración y eliminación definitiva con confirmación explícita.
  - Búsqueda global por nombre, extensión y etiquetas; vista cuadrícula y lista; panel lateral de propiedades.
- **Galería multimedia estilo Google Fotos:**
  - Organización cronológica por días, meses y años, con filtros por fecha y favoritos.
  - Generación automática de miniaturas WebP (`sharp`) y extracción de metadatos **EXIF y GPS** (`exifr`).
  - Visor en pantalla completa (Lightbox) con navegación, zoom, presentación de diapositivas y reproductor de video con Range seeking.
  - Álbumes virtuales sin duplicación física.
- **Gestor de transferencias:** Progreso individual y general, velocidad en tiempo real, ETA, cola con concurrencia configurable, cancelación y reintentos.
- **Sincronización, reconciliación y copias de seguridad:** Escaneo del canal, importación de metadatos, detección de eliminaciones externas sin pérdida silenciosa, exportación y restauración de catálogo JSON.
- **Seguridad desde el diseño:** Contraseñas con `bcrypt`, JWT en cookies `HttpOnly + SameSite`, protección CSRF double-submit, rate limiting, Helmet, validación Zod, sanitización de nombres y aislamiento estricto por usuario.

---

## Estructura del proyecto

```text
TeleCloud/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma               # Esquema principal MySQL 8.4 (16 tablas)
│   │   ├── schema.sqlite.prisma        # Esquema de paridad SQLite (solo pruebas/dev local sin MySQL)
│   │   └── migrations/                 # Migraciones SQL oficiales para MySQL
│   ├── src/
│   │   ├── config/                     # Variables de entorno y cliente Prisma
│   │   ├── docs/                       # Especificación OpenAPI 3.0 / Swagger
│   │   ├── middleware/                 # Auth JWT/Cookies, CSRF, Rate Limit, Multer disk storage
│   │   ├── routes/                     # auth, telegram, folders, files, albums, tags, system
│   │   ├── services/                   # fileService, mediaService, syncService, activityService
│   │   ├── storage/                    # Interfaz StorageProvider, TelegramStorageProvider, LocalMockStorageProvider
│   │   ├── utils/                      # AES-256-GCM, SHA-256, sanitización, retry FLOOD_WAIT, logger
│   │   ├── app.ts
│   │   └── index.ts
│   ├── tests/                          # Pruebas unitarias e integración (Vitest + Supertest)
│   └── Dockerfile
├── frontend/
│   ├── public/                         # manifest.webmanifest (PWA) y favicon SVG
│   ├── src/
│   │   ├── components/                 # Layout, UI primitives, FileDetails, PreviewModal, PhotoLightbox, TransferDrawer
│   │   ├── context/                    # AuthContext, TransferContext
│   │   ├── i18n/                       # Diccionario en español preparado para i18n
│   │   ├── lib/                        # Cliente API con CSRF/refresh y utilidades
│   │   ├── pages/                      # Auth, Dashboard, Drive, Photos, Albums, Settings
│   │   └── types/                      # Contratos TypeScript estrictos
│   ├── nginx.conf
│   └── Dockerfile
├── docs/
│   ├── ARCHITECTURE.md                 # Viabilidad Telegram, riesgos, arquitectura y seguridad
│   ├── ER_DIAGRAM.md                   # Diagrama Entidad-Relación (Mermaid)
│   ├── API.md                          # Referencia de endpoints REST y Swagger
│   ├── WINDOWS_INSTALL.md              # Manual de instalación en Windows 10 y 11
│   ├── TELEGRAM_SETUP.md               # Manual de configuración en my.telegram.org
│   ├── DEPLOYMENT.md                   # Guía de despliegue en VPS con Docker y HTTPS
│   └── ADR.md                          # Registro de decisiones arquitectónicas
├── docker-compose.yml
├── .env.example
└── package.json
```

---

## Inicio rápido con Docker Compose (MySQL 8.4)

```bash
cp .env.example .env
# Edite .env y defina JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ENCRYPTION_KEY y (opcional) TELEGRAM_API_ID / TELEGRAM_API_HASH
docker compose up -d --build
```

- **Frontend:** http://localhost:8080
- **Backend API:** http://localhost:4000/api/health
- **Swagger UI:** http://localhost:4000/api/docs

Para desarrollo local en Windows 10/11 (con MySQL o modo de pruebas local), consulte [`docs/WINDOWS_INSTALL.md`](./docs/WINDOWS_INSTALL.md).

---

## Documentación técnica

1. [Arquitectura, viabilidad y análisis de riesgos](./docs/ARCHITECTURE.md)
2. [Diagrama Entidad-Relación](./docs/ER_DIAGRAM.md)
3. [Documentación de la API REST](./docs/API.md)
4. [Manual de instalación en Windows 10/11](./docs/WINDOWS_INSTALL.md)
5. [Manual de configuración de Telegram MTProto](./docs/TELEGRAM_SETUP.md)
6. [Instrucciones de despliegue en VPS](./docs/DEPLOYMENT.md)
7. [Registro de decisiones arquitectónicas (ADR)](./docs/ADR.md)
