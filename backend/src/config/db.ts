import mongoose from 'mongoose';
import { logger } from './logger.js';

export async function connectDatabase(uri: string, maxRetries = 3): Promise<void> {
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }
  let attempt = 0;
  while (true) {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 8000,
      });
      logger.info('Connected to MongoDB');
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
