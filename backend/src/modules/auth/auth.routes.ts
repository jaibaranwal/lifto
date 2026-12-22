import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  loginInputSchema,
  onboardingInputSchema,
  registerInputSchema,
  uuidSchema,
  type AuthUserDto,
} from '@lifto/shared';
import { env } from '../../config/env.js';
import { requireAuth, signAccessToken } from '../../middleware/auth.js';
import { csrfGuard } from '../../middleware/csrfGuard.js';
import { validateBody } from '../../middleware/validate.js';
import { requireVerifiedEmail } from '../../middleware/workspaceAuth.js';
import {
  SubscriptionEntitlementModel,
  UserModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
  type IUser,
} from '../../models/index.js';
import {
  createGoogleTokenVerifier,
  type GoogleTokenVerifier,
} from '../../providers/auth/GoogleOAuthProvider.js';
import { createMailProvider, type MailProvider } from '../../providers/mail/MailProvider.js';
import { generateRandomToken, sha256Hex } from '../../utils/crypto.js';
import {
  asyncHandler,
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../utils/errors.js';

const REFRESH_COOKIE_NAME = 'lifto_rt';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function setRefreshCookie(res: Response, rawRefreshToken: string): void {
  const isProd = env.NODE_ENV === 'production';
  res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'lax' : 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TTL_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  const isProd = env.NODE_ENV === 'production';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'lax' : 'lax',
    path: '/api/v1/auth',
  });
}

function serializeUser(user: IUser): AuthUserDto {
  const providers: Array<'password' | 'google'> =
    Array.isArray(user.authProviders) && user.authProviders.length > 0
      ? user.authProviders
      : ['password'];
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    onboardingCompleted: Boolean(user.onboardingCompleted),
    authProviders: providers,
    hasPassword: providers.includes('password'),
    avatarUrl: user.avatarUrl ?? null,
    preferences: user.preferences,
    createdAt: user.createdAt.toISOString(),
  };
}

async function createInitialPersonalWorkspace(user: IUser): Promise<string> {
  const workspaceClientId = crypto.randomUUID();
  await WorkspaceModel.create({
    clientId: workspaceClientId,
    name: `${user.name.split(' ')[0] || 'My'}'s Household`,
    type: 'household',
    ownerUserId: user._id,
    currency: user.preferences.defaultCurrency || 'INR',
    locale: user.preferences.locale || 'en-IN',
    timezone: 'Asia/Kolkata',
  });
  await WorkspaceMembershipModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: workspaceClientId,
    userId: user._id,
    invitedEmail: user.email,
    role: 'owner',
    status: 'active',
    invitedByUserId: user._id,
    acceptedAt: new Date(),
  });
  await SubscriptionEntitlementModel.create({
    workspaceId: workspaceClientId,
    planTier: 'cloud-individual',
    status: 'active',
  });
  return workspaceClientId;
}

export function createAuthRouter(
  mailProvider: MailProvider = createMailProvider(),
  googleVerifier: GoogleTokenVerifier = createGoogleTokenVerifier()
): Router {
  const router = Router();

  router.get('/auth/google/config', (_req, res) => {
    const enabled = googleVerifier.isConfigured();
    res.json({
      enabled,
      clientId: enabled ? googleVerifier.clientId : null,
      scopes: ['openid', 'email', 'profile'],
    });
  });

  router.post(
    '/auth/register',
    validateBody(registerInputSchema),
    asyncHandler(async (req, res) => {
      const { name, email, password } = req.body as z.infer<typeof registerInputSchema>;
      if (
        (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') &&
        !mailProvider.isConfigured()
      ) {
        throw new ServiceUnavailableError(
          'Email verification delivery is temporarily unavailable on this server. Please continue with Sign in with Google.',
          'EMAIL_SIGNUP_UNAVAILABLE'
        );
      }
      const normalizedEmail = email.toLowerCase();

      const existing = await UserModel.findOne({ email: normalizedEmail });
      if (existing) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const rawVerifyToken = generateRandomToken(24);
      const rawRefreshToken = generateRandomToken(32);
      const familyId = crypto.randomUUID();
      const refreshExpires = new Date(Date.now() + REFRESH_TTL_MS);

      const user = await UserModel.create({
        name,
        email: normalizedEmail,
        passwordHash,
        authProviders: ['password'],
        emailVerified: false,
        onboardingCompleted: false,
        emailVerificationToken: {
          tokenHash: sha256Hex(rawVerifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
        refreshTokens: [
          {
            tokenHash: sha256Hex(rawRefreshToken),
            familyId,
            expiresAt: refreshExpires,
            userAgent: req.get('user-agent') ?? '',
          },
        ],
        lastLoginAt: new Date(),
      });

      await createInitialPersonalWorkspace(user);

      const verifyUrl = `${env.CLIENT_URL}/auth?verifyToken=${rawVerifyToken}`;
      const mailResult = await mailProvider.send({
        to: normalizedEmail,
        subject: 'Verify your LIFTO email address',
        text: `Welcome to LIFTO. Verify your email by opening: ${verifyUrl}`,
        html: `<p>Welcome to <strong>LIFTO</strong>.</p><p><a href="${verifyUrl}">Verify email address</a></p>`,
      });

      const accessToken = signAccessToken({
        id: String(user._id),
        email: user.email,
        name: user.name,
      });
      setRefreshCookie(res, rawRefreshToken);

      res.status(201).json({
        user: serializeUser(user),
        accessToken,
        emailDispatch: {
          delivered: mailResult.delivered,
          provider: mailResult.provider,
        },
        ...(env.NODE_ENV === 'development' && !mailProvider.isConfigured()
          ? { devVerificationToken: rawVerifyToken }
          : {}),
      });
    })
  );

  router.post(
    '/auth/google',
    validateBody(z.object({ credential: z.string().min(20) })),
    asyncHandler(async (req, res) => {
      const { credential } = req.body as { credential: string };
      const identity = await googleVerifier.verifyIdToken(credential);

      const now = new Date();
      const rawRefreshToken = generateRandomToken(32);
      const familyId = crypto.randomUUID();
      const refreshEntry = {
        tokenHash: sha256Hex(rawRefreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: req.get('user-agent') ?? '',
        createdAt: now,
      };

      let user = (await UserModel.findOne({ googleSub: identity.sub }).select(
        '+googleSub +refreshTokens +passwordHash'
      )) as (IUser & { save: () => Promise<unknown> }) | null;
      let isNewUser = false;

      if (!user) {
        user = (await UserModel.findOne({ email: identity.email }).select(
          '+googleSub +refreshTokens +passwordHash +emailVerificationToken'
        )) as (IUser & { save: () => Promise<unknown> }) | null;

        if (user) {
          // Account-takeover protection: if an unverified password account existed, drop unverified password credentials
          if (!user.emailVerified) {
            user.passwordHash = null;
            user.emailVerificationToken = null;
            user.refreshTokens = [];
            user.authProviders = ['google'];
          } else if (!user.authProviders.includes('google')) {
            user.authProviders = [...user.authProviders, 'google'];
          }
          user.googleSub = identity.sub;
          user.emailVerified = true;
          if (!user.name || user.name === 'LIFTO User') user.name = identity.name;
          if (identity.picture) user.avatarUrl = identity.picture;
        } else {
          isNewUser = true;
          user = await UserModel.create({
            name: identity.name,
            email: identity.email,
            googleSub: identity.sub,
            passwordHash: null,
            authProviders: ['google'],
            avatarUrl: identity.picture ?? null,
            emailVerified: true,
            onboardingCompleted: false,
            refreshTokens: [refreshEntry],
            lastLoginAt: now,
          });
          await createInitialPersonalWorkspace(user);
        }
      }

      if (!isNewUser) {
        user.avatarUrl = identity.picture ?? user.avatarUrl ?? null;
        user.refreshTokens = [...user.refreshTokens.filter((t) => t.expiresAt > now).slice(-9), refreshEntry];
        user.lastLoginAt = now;
        await user.save();
      }

      const accessToken = signAccessToken({
        id: String(user._id),
        email: user.email,
        name: user.name,
      });
      setRefreshCookie(res, rawRefreshToken);

      res.status(isNewUser ? 201 : 200).json({
        user: serializeUser(user),
        accessToken,
        isNewUser,
      });
    })
  );

  router.post(
    '/auth/google/link',
    requireAuth,
    validateBody(z.object({ credential: z.string().min(20) })),
    asyncHandler(async (req, res) => {
      const { credential } = req.body as { credential: string };
      const identity = await googleVerifier.verifyIdToken(credential);

      const user = await UserModel.findById(req.user!.id).select('+googleSub');
      if (!user) throw new NotFoundError('User not found');

      if (identity.email !== user.email.toLowerCase()) {
        throw new UnauthorizedError(
          'Google account email must match your LIFTO account email to link safely',
          'GOOGLE_EMAIL_MISMATCH'
        );
      }

      const existingSubOwner = await UserModel.findOne({
        googleSub: identity.sub,
        _id: { $ne: user._id },
      });
      if (existingSubOwner) {
        throw new ConflictError('This Google account is already linked to another user', 'GOOGLE_ALREADY_LINKED');
      }

      user.googleSub = identity.sub;
      user.emailVerified = true;
      user.emailVerificationToken = null;
      if (!user.authProviders.includes('google')) {
        user.authProviders = [...user.authProviders, 'google'];
      }
      if (identity.picture) user.avatarUrl = identity.picture;
      await user.save();

      res.json({ data: serializeUser(user) });
    })
  );

  router.delete(
    '/auth/google/link',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.user!.id).select('+googleSub +passwordHash');
      if (!user) throw new NotFoundError('User not found');
      if (!user.passwordHash || !user.authProviders.includes('password')) {
        throw new ConflictError(
          'Set an account password before unlinking Sign in with Google',
          'PASSWORD_REQUIRED'
        );
      }
      user.googleSub = null;
      user.authProviders = user.authProviders.filter((p) => p !== 'google');
      if (user.authProviders.length === 0) user.authProviders = ['password'];
      await user.save();
      res.json({ data: serializeUser(user) });
    })
  );

  router.post(
    '/auth/onboarding',
    requireAuth,
    requireVerifiedEmail,
    validateBody(
      onboardingInputSchema.extend({
        workspaceId: uuidSchema.optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof onboardingInputSchema> & { workspaceId?: string };
      const user = await UserModel.findById(req.user!.id);
      if (!user) throw new NotFoundError('User not found');

      let workspace = body.workspaceId
        ? await WorkspaceModel.findOne({
            clientId: body.workspaceId,
            ownerUserId: user._id,
            deletedAt: null,
          })
        : await WorkspaceModel.findOne({
            ownerUserId: user._id,
            deletedAt: null,
          }).sort({ createdAt: 1 });

      if (!workspace) {
        const wsId = await createInitialPersonalWorkspace(user);
        workspace = await WorkspaceModel.findOne({ clientId: wsId, deletedAt: null });
      }
      if (!workspace) throw new NotFoundError('Workspace not found');

      workspace.name = body.workspaceName;
      workspace.type = body.workspaceType;
      workspace.currency = body.currency;
      workspace.locale = body.locale;
      workspace.timezone = body.timezone;
      await workspace.save();

      user.preferences = {
        ...user.preferences,
        defaultCurrency: body.currency,
        locale: body.locale,
      };
      user.onboardingCompleted = true;
      await user.save();

      res.json({
        user: serializeUser(user),
        workspace: {
          ...workspace.toObject(),
          ownerUserId: String(workspace.ownerUserId),
          myRole: 'owner' as const,
          createdAt: workspace.createdAt.toISOString(),
          updatedAt: workspace.updatedAt.toISOString(),
          deletedAt: null,
        },
      });
    })
  );

  router.post(
    '/auth/verify-email',
    validateBody(z.object({ token: z.string().min(10) })),
    asyncHandler(async (req, res) => {
      const { token } = req.body as { token: string };
      const tokenHash = sha256Hex(token);
      const user = await UserModel.findOne({
        'emailVerificationToken.tokenHash': tokenHash,
        'emailVerificationToken.expiresAt': { $gt: new Date() },
      }).select('+emailVerificationToken');

      if (!user) {
        throw new BadRequestError('Invalid or expired verification token', 'TOKEN_INVALID');
      }

      user.emailVerified = true;
      user.emailVerificationToken = null;
      await user.save();

      res.json({ emailVerified: true });
    })
  );

  router.post(
    '/auth/resend-verification',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.user!.id);
      if (!user) throw new NotFoundError('User not found');
      if (user.emailVerified) {
        res.status(200).json({ emailVerified: true, emailDispatch: { delivered: false, provider: 'already-verified' } });
        return;
      }

      const rawVerifyToken = generateRandomToken(24);
      user.emailVerificationToken = {
        tokenHash: sha256Hex(rawVerifyToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      };
      await user.save();

      const verifyUrl = `${env.CLIENT_URL}/auth?verifyToken=${rawVerifyToken}`;
      const mailResult = await mailProvider.send({
        to: user.email,
        subject: 'Verify your LIFTO email address',
        text: `Verify your email: ${verifyUrl}`,
        html: `<p><a href="${verifyUrl}">Verify your LIFTO email</a></p>`,
      });

      res.status(202).json({
        emailDispatch: { delivered: mailResult.delivered, provider: mailResult.provider },
        ...(env.NODE_ENV === 'development' && !mailProvider.isConfigured()
          ? { devVerificationToken: rawVerifyToken }
          : {}),
      });
    })
  );

  router.post(
    '/auth/login',
    validateBody(loginInputSchema),
    asyncHandler(async (req, res) => {
      const { email, password } = req.body as z.infer<typeof loginInputSchema>;
      const user = await UserModel.findOne({ email: email.toLowerCase() }).select(
        '+passwordHash +refreshTokens +revokedFamilies'
      );
      if (!user) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }
      if (!user.passwordHash) {
        throw new UnauthorizedError(
          'This account uses Sign in with Google. Sign in with Google or reset your password first.',
          'PASSWORD_NOT_SET'
        );
      }

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const rawRefreshToken = generateRandomToken(32);
      const familyId = crypto.randomUUID();
      const now = new Date();
      const activeTokens = user.refreshTokens.filter((t) => t.expiresAt > now).slice(-9);
      activeTokens.push({
        tokenHash: sha256Hex(rawRefreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: req.get('user-agent') ?? '',
        createdAt: now,
      });

      user.refreshTokens = activeTokens;
      user.lastLoginAt = now;
      await user.save();

      const accessToken = signAccessToken({
        id: String(user._id),
        email: user.email,
        name: user.name,
      });
      setRefreshCookie(res, rawRefreshToken);

      res.json({
        user: serializeUser(user),
        accessToken,
      });
    })
  );

  router.post(
    '/auth/refresh',
    csrfGuard,
    asyncHandler(async (req, res) => {
      const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      if (!rawCookie) {
        throw new UnauthorizedError('Missing refresh session cookie', 'REFRESH_MISSING');
      }

      const tokenHash = sha256Hex(rawCookie);
      // Look up active session matching tokenHash
      const user = await UserModel.findOne({
        'refreshTokens.tokenHash': tokenHash,
      }).select('+refreshTokens +revokedFamilies');

      if (!user) {
        // Check if this rotated token was previously used and rotated? Track replay via signed/lookup:
        clearRefreshCookie(res);
        throw new UnauthorizedError('Invalid or revoked refresh session', 'REFRESH_INVALID');
      }

      const entry = user.refreshTokens.find((t) => t.tokenHash === tokenHash);
      const now = new Date();
      if (!entry || entry.expiresAt <= now) {
        user.refreshTokens = user.refreshTokens.filter((t) => t.tokenHash !== tokenHash);
        await user.save();
        clearRefreshCookie(res);
        throw new UnauthorizedError('Refresh session expired', 'REFRESH_EXPIRED');
      }

      // If family was marked revoked, reject & purge
      if (user.revokedFamilies.some((f) => f.familyId === entry.familyId)) {
        user.refreshTokens = user.refreshTokens.filter((t) => t.familyId !== entry.familyId);
        await user.save();
        clearRefreshCookie(res);
        throw new UnauthorizedError('Refresh token family revoked', 'TOKEN_REUSE_DETECTED');
      }

      // Atomic rotation using conditional update so concurrent reuse detects race cleanly
      const nextRawToken = generateRandomToken(32);
      const nextHash = sha256Hex(nextRawToken);
      const updated = await UserModel.findOneAndUpdate(
        {
          _id: user._id,
          'refreshTokens.tokenHash': tokenHash,
        },
        {
          $set: {
            'refreshTokens.$.tokenHash': nextHash,
            'refreshTokens.$.expiresAt': new Date(Date.now() + REFRESH_TTL_MS),
          },
        }
      );

      if (!updated) {
        // Concurrent/replayed refresh detected on rotated token -> revoke entire family!
        await UserModel.updateOne(
          { _id: user._id },
          {
            $pull: { refreshTokens: { familyId: entry.familyId } },
            $push: { revokedFamilies: { familyId: entry.familyId, revokedAt: now } },
          }
        );
        clearRefreshCookie(res);
        throw new UnauthorizedError('Refresh token reuse detected; session revoked', 'TOKEN_REUSE_DETECTED');
      }

      const accessToken = signAccessToken({
        id: String(user._id),
        email: user.email,
        name: user.name,
      });
      setRefreshCookie(res, nextRawToken);
      res.json({ accessToken, user: serializeUser(user) });
    })
  );

  router.post(
    '/auth/logout',
    csrfGuard,
    asyncHandler(async (req, res) => {
      const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      if (rawCookie) {
        const tokenHash = sha256Hex(rawCookie);
        await UserModel.updateOne(
          { 'refreshTokens.tokenHash': tokenHash },
          { $pull: { refreshTokens: { tokenHash } } }
        );
      }
      clearRefreshCookie(res);
      res.status(204).end();
    })
  );

  router.post(
    '/auth/forgot-password',
    validateBody(z.object({ email: z.string().email() })),
    asyncHandler(async (req, res) => {
      const { email } = req.body as { email: string };
      const user = await UserModel.findOne({ email: email.toLowerCase() });
      let mailResult: { delivered: boolean; provider: string } = {
        delivered: false,
        provider: 'not-sent',
      };

      if (user) {
        const rawReset = generateRandomToken(24);
        user.resetToken = {
          tokenHash: sha256Hex(rawReset),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        };
        await user.save();

        const resetUrl = `${env.CLIENT_URL}/auth?resetToken=${rawReset}`;
        const sent = await mailProvider.send({
          to: user.email,
          subject: 'Reset your LIFTO password',
          text: `Reset your password: ${resetUrl}`,
          html: `<p><a href="${resetUrl}">Reset LIFTO password</a></p>`,
        });
        mailResult = { delivered: sent.delivered, provider: sent.provider };
      }

      // Always return 202 so account existence isn't leaked
      res.status(202).json({ accepted: true, emailDispatch: mailResult });
    })
  );

  router.post(
    '/auth/reset-password',
    validateBody(
      z.object({
        token: z.string().min(10),
        password: z.string().min(10).max(128),
      })
    ),
    asyncHandler(async (req, res) => {
      const { token, password } = req.body as { token: string; password: string };
      const tokenHash = sha256Hex(token);
      const user = await UserModel.findOne({
        'resetToken.tokenHash': tokenHash,
        'resetToken.expiresAt': { $gt: new Date() },
      }).select('+resetToken +refreshTokens');

      if (!user) {
        throw new BadRequestError('Invalid or expired password reset token', 'TOKEN_INVALID');
      }

      user.passwordHash = await bcrypt.hash(password, 12);
      if (!user.authProviders.includes('password')) {
        user.authProviders = [...user.authProviders, 'password'];
      }
      user.emailVerified = true;
      user.resetToken = null;
      user.refreshTokens = [];
      await user.save();

      clearRefreshCookie(res);
      res.status(204).end();
    })
  );

  // ---- Current User Profile & Security ----
  router.get(
    '/users/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.user!.id);
      if (!user) throw new NotFoundError('User not found');
      res.json({ data: serializeUser(user) });
    })
  );

  router.patch(
    '/users/me',
    requireAuth,
    validateBody(
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        preferences: z
          .object({
            theme: z.enum(['light', 'dark', 'system']).optional(),
            defaultCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
            locale: z.string().trim().min(2).max(20).optional(),
          })
          .optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.user!.id);
      if (!user) throw new NotFoundError('User not found');
      const patch = req.body as {
        name?: string;
        preferences?: Partial<IUser['preferences']>;
      };
      if (patch.name) user.name = patch.name;
      if (patch.preferences) {
        user.preferences = { ...user.preferences, ...patch.preferences };
      }
      await user.save();
      res.json({ data: serializeUser(user) });
    })
  );

  router.patch(
    '/users/me/password',
    requireAuth,
    validateBody(
      z.object({
        currentPassword: z.string().optional(),
        newPassword: z.string().min(10).max(128),
      })
    ),
    asyncHandler(async (req, res) => {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword: string;
      };
      const user = await UserModel.findById(req.user!.id).select('+passwordHash +refreshTokens');
      if (!user) throw new NotFoundError('User not found');

      if (user.passwordHash) {
        if (!currentPassword || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
          throw new UnauthorizedError('Current password is incorrect', 'INVALID_CREDENTIALS');
        }
      }

      user.passwordHash = await bcrypt.hash(newPassword, 12);
      if (!user.authProviders.includes('password')) {
        user.authProviders = [...user.authProviders, 'password'];
      }
      user.refreshTokens = [];
      await user.save();
      clearRefreshCookie(res);
      res.status(204).end();
    })
  );

  router.delete(
    '/users/me',
    requireAuth,
    validateBody(
      z.object({
        password: z.string().optional(),
        confirmDelete: z.string().optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const { password, confirmDelete } = req.body as {
        password?: string;
        confirmDelete?: string;
      };
      const user = await UserModel.findById(req.user!.id).select('+passwordHash');
      if (!user) throw new NotFoundError('User not found');

      if (user.passwordHash) {
        if (!password || !(await bcrypt.compare(password, user.passwordHash))) {
          throw new UnauthorizedError('Incorrect password', 'INVALID_CREDENTIALS');
        }
      } else if (confirmDelete !== 'DELETE') {
        throw new UnauthorizedError('Confirmation "DELETE" is required', 'CONFIRMATION_REQUIRED');
      }

      // Check if user owns any shared workspace with other active members
      const ownedWorkspaces = await WorkspaceModel.find({
        ownerUserId: user._id,
        deletedAt: null,
      });
      for (const ws of ownedWorkspaces) {
        const otherActiveMembers = await WorkspaceMembershipModel.countDocuments({
          workspaceId: ws.clientId,
          status: 'active',
          userId: { $ne: user._id },
        });
        if (otherActiveMembers > 0) {
          throw new ConflictError(
            `Transfer ownership of shared workspace "${ws.name}" before deleting your account`,
            'OWNS_SHARED_WORKSPACE'
          );
        }
      }

      // Revoke memberships and soft-delete solo workspaces
      await WorkspaceMembershipModel.updateMany(
        { userId: user._id },
        { $set: { status: 'revoked', revokedAt: new Date() } }
      );
      for (const ws of ownedWorkspaces) {
        ws.deletedAt = new Date();
        await ws.save();
      }
      await UserModel.deleteOne({ _id: user._id });
      clearRefreshCookie(res);
      res.status(204).end();
    })
  );

  // ---- Web Push Subscriptions (VAPID) ----
  router.get('/push/public-key', (_req, res) => {
    const configured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
    res.json({
      configured,
      publicKey: configured ? env.VAPID_PUBLIC_KEY : null,
    });
  });

  router.post(
    '/users/me/push-subscriptions',
    requireAuth,
    validateBody(
      z.object({
        endpoint: z.string().url(),
        keys: z.object({
          p256dh: z.string().min(10),
          auth: z.string().min(6),
        }),
      })
    ),
    asyncHandler(async (req, res) => {
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
        res.status(503).json({
          error: {
            code: 'WEB_PUSH_UNCONFIGURED',
            message: 'VAPID keys are not configured on the backend server.',
          },
        });
        return;
      }
      const { endpoint, keys } = req.body as {
        endpoint: string;
        keys: { p256dh: string; auth: string };
      };
      await UserModel.updateOne(
        { _id: req.user!.id },
        {
          $pull: { pushSubscriptions: { endpoint } },
        }
      );
      await UserModel.updateOne(
        { _id: req.user!.id },
        {
          $push: {
            pushSubscriptions: {
              endpoint,
              keys,
              userAgent: req.get('user-agent') ?? '',
              createdAt: new Date(),
            },
          },
        }
      );
      res.status(201).json({ subscribed: true });
    })
  );

  router.delete(
    '/users/me/push-subscriptions',
    requireAuth,
    validateBody(z.object({ endpoint: z.string().url() })),
    asyncHandler(async (req, res) => {
      const { endpoint } = req.body as { endpoint: string };
      await UserModel.updateOne(
        { _id: req.user!.id },
        { $pull: { pushSubscriptions: { endpoint } } }
      );
      res.status(204).end();
    })
  );

  return router;
}
