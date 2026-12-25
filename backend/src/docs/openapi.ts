export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'TeleCloud Personal Cloud Storage API',
    version: '1.0.0',
    description:
      'API REST de TeleCloud para gestión de almacenamiento personal respaldado por Telegram MTProto (teleproto) y metadatos en MySQL (Prisma ORM).',
  },
  servers: [
    { url: '/api', description: 'API Base Path' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'telecloud_access',
      },
      csrfHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Estado del servidor y configuración de almacenamiento',
        responses: { '200': { description: 'OK' } },
      },
    },
    '/auth/register': {
      post: { tags: ['Auth'], summary: 'Registrar una nueva cuenta de usuario', responses: { '201': { description: 'Usuario creado' } } },
    },
    '/auth/login': {
      post: { tags: ['Auth'], summary: 'Iniciar sesión (emite cookies HttpOnly y CSRF)', responses: { '200': { description: 'Autenticado' } } },
    },
    '/auth/refresh': {
      post: { tags: ['Auth'], summary: 'Rotar y renovar tokens de sesión', responses: { '200': { description: 'Renovado' } } },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Cerrar sesión y revocar refresh token', responses: { '200': { description: 'OK' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Obtener perfil del usuario autenticado', responses: { '200': { description: 'Perfil' } } },
    },
    '/telegram/status': {
      get: { tags: ['Telegram'], summary: 'Estado real de vinculación con Telegram y proveedor activo', responses: { '200': { description: 'Estado' } } },
    },
    '/telegram/auth/start': {
      post: { tags: ['Telegram'], summary: 'Enviar código de inicio de sesión MTProto al teléfono', responses: { '200': { description: 'Código enviado' } } },
    },
    '/telegram/auth/verify': {
      post: { tags: ['Telegram'], summary: 'Verificar código de Telegram (puede requerir 2FA)', responses: { '200': { description: 'Verificado o requiere 2FA' } } },
    },
    '/telegram/auth/2fa': {
      post: { tags: ['Telegram'], summary: 'Completar autenticación 2FA SRP de Telegram', responses: { '200': { description: 'Conectado' } } },
    },
    '/telegram/channels/remote': {
      get: { tags: ['Telegram'], summary: 'Listar canales privados del usuario en Telegram', responses: { '200': { description: 'Lista de canales' } } },
    },
    '/telegram/channels/create': {
      post: { tags: ['Telegram'], summary: 'Crear canal privado autorizado para almacenamiento', responses: { '201': { description: 'Canal creado' } } },
    },
    '/telegram/unlink': {
      delete: { tags: ['Telegram'], summary: 'Desvincular cuenta de Telegram y eliminar sesión cifrada', responses: { '200': { description: 'Desvinculado' } } },
    },
    '/folders': {
      get: { tags: ['Folders'], summary: 'Listar carpetas virtuales y breadcrumbs', responses: { '200': { description: 'Carpetas' } } },
      post: { tags: ['Folders'], summary: 'Crear carpeta virtual', responses: { '201': { description: 'Carpeta creada' } } },
    },
    '/folders/{id}': {
      patch: { tags: ['Folders'], summary: 'Renombrar o mover carpeta virtual', responses: { '200': { description: 'Actualizada' } } },
      delete: { tags: ['Folders'], summary: 'Enviar carpeta a papelera o eliminar definitivamente', responses: { '200': { description: 'Eliminada' } } },
    },
    '/files': {
      get: { tags: ['Files'], summary: 'Consultar archivos con filtros, búsqueda y ordenamiento', responses: { '200': { description: 'Lista de archivos' } } },
    },
    '/files/upload': {
      post: { tags: ['Files'], summary: 'Subir uno o varios archivos (soporta relativePaths para carpetas)', responses: { '201': { description: 'Subidos' } } },
    },
    '/files/duplicates': {
      get: { tags: ['Files'], summary: 'Detectar archivos duplicados mediante hash SHA-256', responses: { '200': { description: 'Grupos duplicados' } } },
    },
    '/files/media': {
      get: { tags: ['Media'], summary: 'Galería cronológica de fotografías y videos', responses: { '200': { description: 'Elementos multimedia' } } },
    },
    '/files/{id}/copy': {
      post: { tags: ['Files'], summary: 'Crear copia lógica compartiendo referencia StorageObject (refCount++)', responses: { '201': { description: 'Copia creada' } } },
    },
    '/files/{id}/stream': {
      get: { tags: ['Preview'], summary: 'Streaming parcial con HTTP Range Requests (206 Partial Content)', responses: { '206': { description: 'Contenido parcial' } } },
    },
    '/files/{id}/download': {
      get: { tags: ['Files'], summary: 'Descargar archivo original por streaming', responses: { '200': { description: 'Flujo binario' } } },
    },
    '/files/{id}/thumbnail': {
      get: { tags: ['Media'], summary: 'Obtener miniatura WebP en caché', responses: { '200': { description: 'Imagen WebP' } } },
    },
    '/albums': {
      get: { tags: ['Albums'], summary: 'Listar álbumes virtuales', responses: { '200': { description: 'Álbumes' } } },
      post: { tags: ['Albums'], summary: 'Crear álbum virtual', responses: { '201': { description: 'Álbum creado' } } },
    },
    '/dashboard': {
      get: { tags: ['System'], summary: 'Estadísticas verificables del panel de inicio', responses: { '200': { description: 'Dashboard' } } },
    },
    '/sync/run': {
      post: { tags: ['Sync'], summary: 'Ejecutar sincronización y reconciliación de canal', responses: { '200': { description: 'Resultado SyncJob' } } },
    },
    '/backup/catalog': {
      get: { tags: ['Backup'], summary: 'Exportar catálogo de metadatos en JSON', responses: { '200': { description: 'Archivo JSON' } } },
    },
    '/backup/restore': {
      post: { tags: ['Backup'], summary: 'Restaurar organización virtual desde copia de seguridad JSON', responses: { '200': { description: 'Restaurado' } } },
    },
  },
};
