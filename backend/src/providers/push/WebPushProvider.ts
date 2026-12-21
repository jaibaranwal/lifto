import * as webpush from 'web-push';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface PushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
}

export interface PushSendResult {
  delivered: boolean;
  expired?: boolean;
  statusCode?: number;
  error?: string;
}

export class WebPushProvider {
  private configured: boolean;

  constructor(
    publicKey: string = env.VAPID_PUBLIC_KEY,
    privateKey: string = env.VAPID_PRIVATE_KEY,
    subject: string = `mailto:${env.EMAIL_FROM.match(/<([^>]+)>/)?.[1] ?? 'noreply@lifto.app'}`
  ) {
    this.configured = Boolean(publicKey && privateKey);
    if (this.configured) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async send(sub: PushSubscriptionInput, payload: PushPayload): Promise<PushSendResult> {
    if (!this.configured) {
      return { delivered: false, error: 'VAPID keys not configured' };
    }
    try {
      const res = await webpush.sendNotification(sub, JSON.stringify(payload));
      return { delivered: true, statusCode: res.statusCode };
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      const expired = status === 404 || status === 410;
      logger.warn({ err, status, endpoint: sub.endpoint }, 'Web Push send failed');
      return {
        delivered: false,
        expired,
        statusCode: status,
        error: err instanceof Error ? err.message : 'Push delivery error',
      };
    }
  }
}

export function createWebPushProvider(): WebPushProvider {
  return new WebPushProvider();
}
