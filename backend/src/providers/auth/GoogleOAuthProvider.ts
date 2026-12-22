import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { ServiceUnavailableError, UnauthorizedError } from '../../utils/errors.js';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string | null;
}

export interface GoogleTokenVerifier {
  readonly clientId: string;
  isConfigured(): boolean;
  verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity>;
}

const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

/**
 * Verifies Google Identity Services / OpenID Connect ID tokens server-side
 * using Google's public JWKS and strict audience/issuer/email_verified checks.
 */
export class OfficialGoogleTokenVerifier implements GoogleTokenVerifier {
  readonly clientId: string;
  private client: OAuth2Client;

  constructor(clientId: string = env.GOOGLE_CLIENT_ID) {
    this.clientId = clientId.trim();
    this.client = new OAuth2Client(this.clientId || undefined);
  }

  isConfigured(): boolean {
    return Boolean(this.clientId);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        'Sign in with Google is not configured on this server (GOOGLE_CLIENT_ID missing).',
        'GOOGLE_AUTH_UNCONFIGURED'
      );
    }

    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.clientId,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.sub || !payload.email) {
        throw new UnauthorizedError('Google token payload is incomplete', 'GOOGLE_TOKEN_INVALID');
      }
      if (!VALID_GOOGLE_ISSUERS.has(payload.iss ?? '')) {
        throw new UnauthorizedError('Invalid Google token issuer', 'GOOGLE_TOKEN_INVALID');
      }
      if (!payload.email_verified) {
        throw new UnauthorizedError(
          'Google account email address must be verified',
          'GOOGLE_EMAIL_UNVERIFIED'
        );
      }

      return {
        sub: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: true,
        name: (payload.name || payload.email.split('@')[0] || 'LIFTO User').slice(0, 80),
        picture: payload.picture ?? null,
      };
    } catch (err) {
      if (err instanceof UnauthorizedError || err instanceof ServiceUnavailableError) {
        throw err;
      }
      throw new UnauthorizedError('Invalid or expired Google Sign-In credential', 'GOOGLE_TOKEN_INVALID');
    }
  }
}

export function createGoogleTokenVerifier(): GoogleTokenVerifier {
  return new OfficialGoogleTokenVerifier();
}
