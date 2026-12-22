import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { pingDatabase } from './config/db.js';
import { env, getIntegrationCapabilities } from './config/env.js';
import { logger } from './config/logger.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAssetsRouter } from './modules/assets/assets.routes.js';
import { createAssistantRouter } from './modules/assistant/assistant.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createDocumentsRouter } from './modules/documents/documents.routes.js';
import { createLifecycleRouter } from './modules/lifecycle/lifecycle.routes.js';
import { createOperationsRouter } from './modules/operations/operations.routes.js';
import { createPropertiesRouter } from './modules/properties/properties.routes.js';
import { createWorkspacesRouter } from './modules/workspaces/workspaces.routes.js';
import {
  createGoogleTokenVerifier,
  type GoogleTokenVerifier,
} from './providers/auth/GoogleOAuthProvider.js';
import { createLlmProvider, type LlmProvider } from './providers/llm/LlmProvider.js';
import { createMailProvider, type MailProvider } from './providers/mail/MailProvider.js';
import { createOcrProvider, type ServerOcrProvider } from './providers/ocr/OcrProvider.js';
import { createStorageProvider, type StorageProvider } from './providers/storage/StorageProvider.js';

export interface AppDependencies {
  storage?: StorageProvider;
  mail?: MailProvider;
  ocr?: ServerOcrProvider;
  llm?: LlmProvider;
  googleVerifier?: GoogleTokenVerifier;
}

export function createApp(deps: AppDependencies = {}) {
  const storage = deps.storage ?? createStorageProvider();
  const mail = deps.mail ?? createMailProvider();
  const ocr = deps.ocr ?? createOcrProvider();
  const llm = deps.llm ?? createLlmProvider();
  const googleVerifier = deps.googleVerifier ?? createGoogleTokenVerifier();

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-eval'",
            "'wasm-unsafe-eval'",
            'https://accounts.google.com',
            'https://cdn.jsdelivr.net',
          ],
          workerSrc: ["'self'", 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com'],
          frameSrc: [
            "'self'",
            'blob:',
            'https://accounts.google.com',
            'https://*.s3.filebase.io',
            'https://s3.filebase.io',
          ],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://*.googleusercontent.com',
            'https://*.s3.filebase.io',
            'https://s3.filebase.io',
          ],
          connectSrc: [
            "'self'",
            'blob:',
            'data:',
            'https://accounts.google.com',
            'https://*.s3.filebase.io',
            'https://s3.filebase.io',
            'https://cdn.jsdelivr.net',
            'https://tessdata.projectnaptha.com',
          ],
        },
      },
    })
  );

  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Idempotency-Key', 'If-Match'],
    })
  );

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 1000 : 120,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Minimal public health probe — never expose storage buckets, model IDs, or infrastructure details publicly
  app.get('/api/v1/health', async (_req, res) => {
    const dbConnected = await pingDatabase();
    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'ok' : 'degraded',
      service: 'lifto-api',
      timestamp: new Date().toISOString(),
      database: {
        connected: dbConnected,
      },
      capabilities: {
        googleSignInEnabled: googleVerifier.isConfigured(),
        aiEnabled: llm.isConfigured(),
        emailVerificationRequired: true,
        emailConfigured: mail.isConfigured(),
        emailSignupEnabled:
          mail.isConfigured() ||
          (env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production'),
      },
    });
  });

  // Detailed server integration capabilities restricted to authenticated users only
  app.get('/api/v1/system/capabilities', requireAuth, async (_req, res) => {
    const dbConnected = await pingDatabase();
    const caps = getIntegrationCapabilities(env);
    const storageUsage = storage.getUsageSnapshot
      ? await storage.getUsageSnapshot().catch(() => null)
      : null;
    res.json({
      databaseConnected: dbConnected,
      storageBackend: storage.backend,
      filebaseConfigured: caps.filebaseConfigured,
      r2Configured: caps.r2Configured,
      r2Status: caps.r2Status,
      storageUsage,
      googleSignInEnabled: googleVerifier.isConfigured(),
      aiConfigured: llm.isConfigured(),
      aiProvider: llm.isConfigured() ? llm.providerId : null,
      azureOcrConfigured: caps.azureOcrConfigured,
      emailConfigured: mail.isConfigured(),
      webPushConfigured: caps.webPushConfigured,
    });
  });

  app.use('/api/v1/auth', authLimiter);
  app.use('/api/v1', createAuthRouter(mail, googleVerifier));
  app.use('/api/v1', createWorkspacesRouter(mail));
  app.use('/api/v1', createPropertiesRouter());
  app.use('/api/v1', createAssetsRouter(storage));
  app.use('/api/v1', createDocumentsRouter(storage));
  app.use('/api/v1', createLifecycleRouter());
  app.use('/api/v1', createAssistantRouter(ocr, llm));
  app.use('/api/v1', createOperationsRouter(storage, mail));

  // Unmatched API endpoints always return structured 404 JSON instead of SPA HTML
  app.use('/api/v1', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  // Same-origin SPA hosting in production when frontend/dist exists
  const frontendDistCandidates = [
    path.resolve(process.cwd(), 'frontend/dist'),
    path.resolve(process.cwd(), '../frontend/dist'),
  ];
  const frontendDistDir = frontendDistCandidates.find((dir) =>
    fs.existsSync(path.join(dir, 'index.html'))
  );
  if (env.NODE_ENV === 'production' && frontendDistDir) {
    app.use(
      express.static(frontendDistDir, {
        index: false,
        maxAge: '1h',
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(frontendDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
