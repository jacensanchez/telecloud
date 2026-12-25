# Unified Production Dockerfile for PaaS deployments (Render, Railway, Coolify, etc.)
# Serves both the React SPA and Express API from the same origin (zero CORS/cookie issues).

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

RUN npm ci

COPY backend ./backend
COPY frontend ./frontend

# Build Backend with MySQL Prisma Client
RUN npx --workspace=backend prisma generate --schema=./prisma/schema.prisma
RUN npm --workspace=backend run build

# Build Frontend targeting same-origin /api
ENV VITE_API_URL=/api
RUN npm --workspace=frontend run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV SERVE_FRONTEND=true
ENV FRONTEND_DIST_DIR=/app/public

RUN apk add --no-cache ffmpeg

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci --omit=dev --workspace=backend --include-workspace-root && npm install --no-save prisma@6.6.0

COPY --from=builder /app/backend/prisma ./backend/prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/frontend/dist ./public

RUN mkdir -p /app/data/tmp /app/data/thumbnails /app/data/mock_storage

EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy --schema=./backend/prisma/schema.prisma && node backend/dist/index.js"]
