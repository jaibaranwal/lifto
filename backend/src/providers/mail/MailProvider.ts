import nodemailer, { type Transporter } from 'nodemailer';
import { env, getIntegrationCapabilities } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface MailMessageInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailDispatchResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'unconfigured';
  messageId?: string;
  error?: string;
}

export interface MailProvider {
  isConfigured(): boolean;
  verifyTransport?(): Promise<{ ok: boolean; provider: string; error?: string }>;
  send(message: MailMessageInput): Promise<MailDispatchResult>;
}

export class NodemailerMailProvider implements MailProvider {
  private transporter: Transporter | null = null;
  private mode: 'resend' | 'smtp' | 'unconfigured' = 'unconfigured';

  constructor() {
    const caps = getIntegrationCapabilities(env);
    if (env.RESEND_API_KEY) {
      this.mode = 'resend';
      this.transporter = nodemailer.createTransport({
        host: 'smtp.resend.com',
        port: 465,
        secure: true,
        auth: {
          user: 'resend',
          pass: env.RESEND_API_KEY,
        },
      });
    } else if (caps.emailConfigured && env.SMTP_HOST) {
      this.mode = 'smtp';
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });
    }
  }

  isConfigured(): boolean {
    return this.mode !== 'unconfigured' && this.transporter !== null;
  }

  async verifyTransport(): Promise<{ ok: boolean; provider: string; error?: string }> {
    if (!this.transporter || this.mode === 'unconfigured') {
      return { ok: false, provider: 'unconfigured', error: 'RESEND_API_KEY or SMTP credentials missing' };
    }
    try {
      await this.transporter.verify();
      return { ok: true, provider: this.mode };
    } catch (err) {
      return {
        ok: false,
        provider: this.mode,
        error: err instanceof Error ? err.message : 'SMTP verification failed',
      };
    }
  }

  async send(message: MailMessageInput): Promise<MailDispatchResult> {
    if (!this.transporter || this.mode === 'unconfigured') {
      logger.info({ to: message.to, subject: message.subject }, 'Email dispatch skipped: provider unconfigured');
      return {
        delivered: false,
        provider: 'unconfigured',
        error: 'RESEND_API_KEY or SMTP credentials are not configured',
      };
    }

    try {
      const info = await this.transporter.sendMail({
        from: env.EMAIL_FROM,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return {
        delivered: true,
        provider: this.mode,
        messageId: info.messageId,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mail delivery error';
      logger.error({ err, to: message.to }, 'Mail delivery failed');
      return {
        delivered: false,
        provider: this.mode,
        error: msg,
      };
    }
  }
}

export function createMailProvider(): MailProvider {
  return new NodemailerMailProvider();
}
