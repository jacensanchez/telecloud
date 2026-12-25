import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { logger } from './utils/logger';

const app = createApp();

const server = app.listen(env.port, () => {
  logger.info('TeleCloud backend started', {
    port: env.port,
    nodeEnv: env.nodeEnv,
    databaseProvider: env.databaseProvider,
    telegramCredentialsConfigured: env.hasTelegramCredentials,
    storageMode: env.storageMode,
  });
});

async function shutdown(signal: string) {
  logger.info('Graceful shutdown initiated', { signal });
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
