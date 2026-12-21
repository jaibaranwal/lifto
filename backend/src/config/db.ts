import mongoose from 'mongoose';
import { logger } from './logger.js';

export interface ConnectDatabaseOptions {
  dbName?: string;
  maxRetries?: number;
}

export async function connectDatabase(
  uri: string,
  options: ConnectDatabaseOptions | number = 3
): Promise<void> {
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }
  const resolved = typeof options === 'number' ? { maxRetries: options } : options;
  const maxRetries = resolved.maxRetries ?? 3;
  let attempt = 0;
  while (true) {
    try {
      await mongoose.connect(uri, {
        ...(resolved.dbName ? { dbName: resolved.dbName } : {}),
        serverSelectionTimeoutMS: 8000,
      });
      logger.info({ dbName: resolved.dbName ?? mongoose.connection.name }, 'Connected to MongoDB');
      return;
    } catch (err) {
      attempt += 1;
      logger.error({ err, attempt }, 'MongoDB connection attempt failed');
      if (attempt >= maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}

export async function pingDatabase(): Promise<boolean> {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return false;
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}
