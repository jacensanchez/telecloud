# Manual de Instalación en Windows 10 y Windows 11

Esta guía explica paso a paso cómo ejecutar **TeleCloud** en desarrollo local sobre Windows 10/11.

## Requisitos previos

1. **Node.js 20 LTS o superior** (recomendado 22 LTS / 24): https://nodejs.org
2. **MySQL 8.x** (mediante Docker Desktop, MySQL Installer o Laragon) — *o modo SQLite local para pruebas rápidas sin MySQL*.
3. **Git for Windows** (opcional): https://git-scm.com

> **Nota para usuarios de Laragon en Windows:** Si tienes `OPENSSL_CONF` apuntando a una carpeta de PHP de Laragon y Node muestra un error `OpenSSL configuration error`, limpia la variable en tu sesión de PowerShell antes de ejecutar npm:
> ```powershell
> $env:OPENSSL_CONF = ""
> ```

---

## Opción A: Con MySQL 8 (Recomendado)

### 1. Configurar variables de entorno
Copia `.env.example` a `.env` en la raíz del proyecto:
```powershell
Copy-Item .env.example .env
```
Edita `.env` y configura:
- `DATABASE_PROVIDER=mysql`
- `DATABASE_URL="mysql://telecloud:tu_password@localhost:3306/telecloud"`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` y `ENCRYPTION_KEY` (64 caracteres hexadecimales).
- `TELEGRAM_API_ID` y `TELEGRAM_API_HASH` (si deseas conectar Telegram real; déjalos vacíos para usar el modo simulado local).

### 2. Instalar dependencias
```powershell
npm install
```

### 3. Generar Prisma Client y aplicar migraciones MySQL
```powershell
npm run db:generate
npm run db:migrate
```

### 4. Iniciar backend y frontend (en dos terminales PowerShell)
Terminal 1 (Backend en http://localhost:4000):
```powershell
npm run dev:backend
```

Terminal 2 (Frontend en http://localhost:5173):
```powershell
npm run dev:frontend
```

Abre http://localhost:5173 en tu navegador y crea tu cuenta inicial.

---

## Opción B: Desarrollo / Pruebas rápidas sin servidor MySQL (SQLite)

Si deseas probar la aplicación inmediatamente sin instalar MySQL ni Docker:

1. En `.env` define:
   ```env
   DATABASE_PROVIDER=sqlite
   DATABASE_URL="file:./dev.db"
   ```
2. Ejecuta:
   ```powershell
   npm install
   npm run db:setup:local
   ```
3. Inicia `npm run dev:backend` y `npm run dev:frontend`.

---

## Opción C: Todo con Docker Desktop en Windows

1. Instala **Docker Desktop** con backend WSL2.
2. Copia `.env.example` a `.env` y asigna secretos seguros.
3. Ejecuta:
   ```powershell
   docker compose up -d --build
   ```
4. Accede a http://localhost:8080.
