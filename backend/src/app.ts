import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { globalRateLimiter } from './middleware/rateLimit';
import { errorHandler } from './utils/errors';
import { openApiSpec } from './docs/openapi';
import authRoutes from './routes/auth';
import telegramRoutes from './routes/telegram';
import folderRoutes from './routes/folders';
import fileRoutes from './routes/files';
import albumRoutes from './routes/albums';
import tagRoutes from './routes/tags';
import systemRoutes from './routes/system';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = [env.frontendUrl, 'http://localhost:5173', 'http://localhost:8080', 'http://127.0.0.1:5173'];
        if (allowed.includes(origin) || !env.isProd) {
          return callback(null, true);
        }
        return callback(new Error('Origen CORS no permitido'));
      },
      credentials: true,
    })
  );

  app.use(globalRateLimiter);
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'TeleCloud API',
      version: '1.0.0',
      databaseProvider: env.databaseProvider,
      telegramCredentialsConfigured: env.hasTelegramCredentials,
      storageMode: env.storageMode,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use('/api/auth', authRoutes);
  app.use('/api/telegram', telegramRoutes);
  app.use('/api/folders', folderRoutes);
  app.use('/api/files', fileRoutes);
  app.use('/api/albums', albumRoutes);
  app.use('/api/tags', tagRoutes);
  app.use('/api', systemRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Ruta de API no encontrada.',
      },
    });
  });

  app.use(errorHandler);

  return app;
}
