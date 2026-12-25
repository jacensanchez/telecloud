# Diagrama Entidad-Relación (ER) – TeleCloud

Modelo relacional normalizado diseñado para **MySQL 8.4** mediante **Prisma ORM** ([`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma)).

```mermaid
erDiagram
    users ||--o{ user_sessions : "tiene"
    users ||--o| telegram_accounts : "vincula"
    users ||--o{ storage_channels : "administra"
    users ||--o{ folders : "organiza"
    users ||--o{ storage_objects : "almacena"
    users ||--o{ files : "posee"
    users ||--o{ albums : "crea"
    users ||--o{ tags : "define"
    users ||--o{ favorites : "marca"
    users ||--o{ upload_tasks : "ejecuta"
    users ||--o{ sync_jobs : "inicia"
    users ||--o{ activity_logs : "genera"
    users ||--o| user_settings : "configura"

    telegram_accounts ||--o{ storage_channels : "autoriza"
    storage_channels ||--o{ storage_objects : "contiene"
    storage_channels ||--o{ sync_jobs : "sincroniza"

    folders ||--o{ folders : "subcarpetas"
    folders ||--o{ files : "agrupa"

    storage_objects ||--o{ files : "referenciado_por"

    albums ||--o{ album_files : "incluye"
    files ||--o{ album_files : "pertenece"

    tags ||--o{ file_tags : "etiqueta"
    files ||--o{ file_tags : "asociado"

    files ||--o{ favorites : "favorito"
```

## Decisiones clave del modelo

1. **Separación `files` vs `storage_objects`:**
   - `storage_objects` representa el objeto físico único en el canal remoto (`external_channel_id`, `external_message_id`, `sha256_hash`, `ref_count`).
   - `files` representa cada entrada lógica visible en el árbol de carpetas (`folder_id`, `custom_name`, `deleted_at`, metadatos EXIF y miniatura).
   - **Beneficio:** Renombrar, mover o crear copias lógicas nunca requiere volver a subir el binario a Telegram; la eliminación remota ocurre únicamente cuando `ref_count === 0`.
2. **Soporte para archivos de hasta 4 GB (Telegram Premium):**
   - `size_bytes`, `total_bytes` y `uploaded_bytes` usan `BIGINT` para superar el límite de 2.14 GB del tipo `INT`.
3. **Álbumes virtuales (`albums` + `album_files`):**
   - Relación N:M sin duplicar archivos físicos ni consumir espacio adicional.
4. **Índices compuestos de rendimiento:**
   - `files(user_id, folder_id, deleted_at)`, `files(user_id, category, deleted_at)`, `files(user_id, sha256_hash)`, `files(user_id, captured_at)`.
   - `storage_objects(user_id, sha256_hash)`, `storage_objects(storage_channel_id, external_message_id)`.
