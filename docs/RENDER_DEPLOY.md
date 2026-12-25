# Despliegue sencillo en Render (desde GitHub)

TeleCloud incluye un `Dockerfile` unificado y un archivo `render.yaml` (Blueprint) para desplegar **Frontend + Backend + `ffmpeg`** en un **solo servicio web de Render** bajo el mismo dominio HTTPS (sin problemas de CORS ni cookies `HttpOnly`).

---

## Paso 1: Crear una base de datos MySQL gratuita (2 minutos)

Render no incluye MySQL gestionado nativo, por lo que puedes usar una base de datos **MySQL 8 gratuita** en cualquiera de estos proveedores:

- **Opción A – Aiven Free MySQL (recomendado):** https://aiven.io
  1. Crea una cuenta gratuita y haz clic en **Create service → MySQL → Free Plan**.
  2. Cuando el servicio esté en estado *Running*, copia la **Service URI** (`mysql://avnadmin:...@...aivencloud.com:PUERTO/defaultdb?ssl-mode=REQUIRED`).
  3. Para compatibilidad con Prisma, cambia `?ssl-mode=REQUIRED` al final por `?sslaccept=accept_invalid_certs` (o deja SSL por defecto si tu URI usa certificado CA válido).
- **Opción B – TiDB Cloud Serverless (compatible MySQL, gratis):** https://tidbcloud.com
  1. Crea un clúster **Serverless (Free)** y obtén la cadena `mysql://usuario:password@host:4000/test?sslaccept=strict`.

---

## Paso 2: Desplegar en Render en 1 clic con `render.yaml`

1. Entra a https://dashboard.render.com e inicia sesión con tu cuenta de **GitHub**.
2. Haz clic en **New + → Blueprint**.
3. Selecciona tu repositorio **`jacensanchez/telecloud`**.
4. Render detectará automáticamente `render.yaml` y generará de forma segura `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` y `ENCRYPTION_KEY`.
5. Solo completa las 3 variables que te pedirá el formulario:
   - `DATABASE_URL`: la URL `mysql://...` que copiaste en el Paso 1.
   - `TELEGRAM_API_ID`: tu API ID de `my.telegram.org`.
   - `TELEGRAM_API_HASH`: tu API Hash de `my.telegram.org`.
6. Haz clic en **Apply / Deploy**.

En ~3–4 minutos Render compilará la imagen Docker, aplicará automáticamente las migraciones de MySQL y te dará tu URL pública HTTPS (ej. `https://telecloud.onrender.com`).

---

## Notas sobre el plan gratuito de Render
- El servicio gratuito entra en reposo tras 15 minutos sin tráfico y tarda ~30–50 segundos en despertar en la primera visita. Tu sesión de Telegram permanece cifrada en MySQL y se reconecta automáticamente.
- El disco local del plan gratuito es efímero: tus archivos originales están seguros en Telegram y tu organización/metadatos en MySQL; las miniaturas se regeneran automáticamente cuando las necesites.
- Para despliegue 24/7 sin suspensión y con disco persistente para caché, puedes pasar al plan **Starter** de Render o usar un VPS con `docker compose` (ver [`DEPLOYMENT.md`](./DEPLOYMENT.md)).
