import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { ensureAllIndexes } from './models/index.js';
import { createApp } from './app.js';

async function main() {
  if (!env.MONGODB_URI || env.MONGODB_URI.includes('<username>')) {
    logger.error(
      'MONGODB_URI is not configured with a valid connection string. Copy .env.example to backend/.env and set MONGODB_URI.'
    );
    process.exit(1);
  }

  await connectDatabase(env.MONGODB_URI, { dbName: env.MONGODB_DB_NAME });
  await ensureAllIndexes();
  logger.info('Verified MongoDB collection indexes');

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, clientUrl: env.CLIENT_URL }, 'LIFTO backend API listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'LIFTO backend startup failed');
  process.exit(1);
});
