import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().optional().default(''),
  MONGODB_DB_NAME: z.string().min(1).default('lifto_dev'),
  MONGODB_VERIFY_DB: z.string().min(1).default('lifto_staging_verify'),
  JWT_ACCESS_SECRET: z.string().min(16).optional(),
  JWT_REFRESH_SECRET: z.string().min(16).optional(),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),

  R2_ACCOUNT_ID: z.string().optional().default(''),
  R2_ACCESS_KEY_ID: z.string().optional().default(''),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(''),
  R2_BUCKET_NAME: z.string().optional().default(''),
  R2_ENDPOINT: z.string().optional().default(''),
  LOCAL_STORAGE_DIR: z.string().default('./local-storage'),

  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(25000),

  AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: z.string().optional().default(''),
  AZURE_DOCUMENT_INTELLIGENCE_KEY: z.string().optional().default(''),

  RESEND_API_KEY: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('LIFTO <noreply@localhost>'),

  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),

  INTERNAL_JOB_SECRET: z.string().min(16).optional(),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  MONGODB_URI: string;
  MONGODB_DB_NAME: string;
  MONGODB_VERIFY_DB: string;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  CLIENT_URL: string;
  API_URL: string;
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET_NAME: string;
  R2_ENDPOINT: string;
  LOCAL_STORAGE_DIR: string;
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;
  OPENAI_TIMEOUT_MS: number;
  AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT: string;
  AZURE_DOCUMENT_INTELLIGENCE_KEY: string;
  RESEND_API_KEY: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_USER: string;
  SMTP_PASS: string;
  EMAIL_FROM: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  INTERNAL_JOB_SECRET: string;
}

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.parse(raw);

  if (parsed.NODE_ENV === 'production') {
    if (!parsed.MONGODB_URI) {
      throw new Error('MONGODB_URI is required in production');
    }
    if (!parsed.JWT_ACCESS_SECRET || !parsed.JWT_REFRESH_SECRET) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required in production');
    }
    if (!parsed.INTERNAL_JOB_SECRET) {
      throw new Error('INTERNAL_JOB_SECRET is required in production');
    }
  }

  return {
    ...parsed,
    JWT_ACCESS_SECRET:
      parsed.JWT_ACCESS_SECRET ?? 'dev-only-access-secret-change-in-production-32chars',
    JWT_REFRESH_SECRET:
      parsed.JWT_REFRESH_SECRET ?? 'dev-only-refresh-secret-change-in-production-32chars',
    INTERNAL_JOB_SECRET:
      parsed.INTERNAL_JOB_SECRET ?? 'dev-only-internal-job-secret-change-in-prod',
  };
}

export const env = loadEnv();

export function getIntegrationCapabilities(config: AppEnv = env) {
  return {
    mongodbConfigured: Boolean(config.MONGODB_URI && !config.MONGODB_URI.includes('<username>')),
    r2Configured: Boolean(
      config.R2_ACCESS_KEY_ID &&
        config.R2_SECRET_ACCESS_KEY &&
        config.R2_BUCKET_NAME &&
        (config.R2_ENDPOINT || config.R2_ACCOUNT_ID)
    ),
    openaiConfigured: Boolean(config.OPENAI_API_KEY),
    azureOcrConfigured: Boolean(
      config.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT && config.AZURE_DOCUMENT_INTELLIGENCE_KEY
    ),
    emailConfigured: Boolean(
      config.RESEND_API_KEY || (config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS)
    ),
    webPushConfigured: Boolean(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY),
  };
}
