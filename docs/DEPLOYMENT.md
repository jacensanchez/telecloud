# Guía de Despliegue en Servidor VPS (Producción)

Esta guía cubre el despliegue seguro de **TeleCloud** en un VPS Linux (Ubuntu 22.04/24.04 o Debian 12) usando Docker Compose y HTTPS con Nginx/Caddy.

## 1. Requisitos del VPS
- CPU: 2 vCPU recomendados (procesamiento de miniaturas `sharp` y streaming).
- RAM: 2 GB mínimo.
- Disco: 20 GB+ (base de datos MySQL, caché de miniaturas WebP y espacio temporal para subidas en curso).
- Docker Engine + Docker Compose Plugin instalados.

## 2. Preparar el entorno

```bash
git clone <url-de-tu-repositorio> telecloud
cd telecloud
cp .env.example .env
```

Genera claves criptográficas seguras:
```bash
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

Configura en `.env`:
- `NODE_ENV=production`
- `COOKIE_SECURE=true` (obligatorio cuando sirvas sobre HTTPS)
- `FRONTEND_URL=https://cloud.tudominio.com`
- `MYSQL_ROOT_PASSWORD` y `MYSQL_PASSWORD` robustas
- `TELEGRAM_API_ID` y `TELEGRAM_API_HASH`

## 3. Levantar los contenedores

```bash
docker compose up -d --build
docker compose ps
```

El contenedor `backend` ejecuta automáticamente `npx prisma migrate deploy` contra MySQL antes de arrancar Express.

## 4. Configurar HTTPS (Ejemplo con Caddy)

Instala Caddy en el host y configura `/etc/caddy/Caddyfile`:

```caddy
cloud.tudominio.com {
    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1
    }
}
```

Recarga Caddy: `sudo systemctl reload caddy`. Caddy gestionará los certificados TLS de Let's Encrypt automáticamente.

## 5. Copias de seguridad recomendadas

1. **Backup diario de MySQL (cron):**
   ```bash
   docker exec telecloud-mysql mysqldump -u telecloud -p"$MYSQL_PASSWORD" telecloud | gzip > /backups/telecloud_$(date +%F).sql.gz
   ```
2. **Exportación del catálogo JSON:** Descargable en cualquier momento desde **Configuración → Exportar catálogo JSON**.
3. **Respaldo de `ENCRYPTION_KEY`:** Guarda una copia segura offline de `ENCRYPTION_KEY`; sin ella no podrás descifrar las sesiones de Telegram almacenadas en BD (aunque siempre podrás volver a vincular tu cuenta).
