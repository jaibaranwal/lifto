import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import {
  CURRENCY_CODE_FALLBACK_LIST,
  inviteMemberInputSchema,
  uuidSchema,
  workspaceSettingsSchema,
} from './schemas.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireWorkspaceRole, requireVerifiedEmail } from '../../middleware/workspaceAuth.js';
import {
  SubscriptionEntitlementModel,
  UserModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
} from '../../models/index.js';
import { createMailProvider, type MailProvider } from '../../providers/mail/MailProvider.js';
import { generateRandomToken, sha256Hex } from '../../utils/crypto.js';
import {
  asyncHandler,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/errors.js';

export function createWorkspacesRouter(mailProvider: MailProvider = createMailProvider()): Router {
  const router = Router();

  router.get(
    '/workspaces',
    requireAuth,
    requireVerifiedEmail,
    asyncHandler(async (req, res) => {
      const memberships = await WorkspaceMembershipModel.find({
        userId: req.user!.objectId,
        status: 'active',
      }).lean();
      const wsIds = memberships.map((m) => m.workspaceId);
      const workspaces = await WorkspaceModel.find({
        clientId: { $in: wsIds },
        deletedAt: null,
      })
        .sort({ createdAt: 1 })
        .lean();

      const roleByWs = new Map(memberships.map((m) => [m.workspaceId, m.role]));
      res.json({
        data: workspaces.map((w) => ({
          ...w,
          ownerUserId: String(w.ownerUserId),
          myRole: roleByWs.get(w.clientId) ?? 'viewer',
          createdAt: w.createdAt.toISOString(),
          updatedAt: w.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.post(
    '/workspaces',
    requireAuth,
    requireVerifiedEmail,
    validateBody(
      z.object({
        clientId: uuidSchema.optional(),
        name: z.string().trim().min(1).max(80),
        type: z.enum(['personal', 'household']).default('household'),
        currency: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{3}$/)
          .default(CURRENCY_CODE_FALLBACK_LIST[0]),
        locale: z.string().trim().min(2).max(20).default('en-IN'),
        timezone: z.string().trim().min(2).max(60).default('Asia/Kolkata'),
      })
    ),
    asyncHandler(async (req, res) => {
      const body = req.body as {
        clientId?: string;
        name: string;
        type: 'personal' | 'household';
        currency: string;
        locale: string;
        timezone: string;
      };
      const clientId = body.clientId ?? crypto.randomUUID();

      const existing = await WorkspaceModel.findOne({ clientId });
      if (existing) {
        const mem = await WorkspaceMembershipModel.findOne({
          workspaceId: existing.clientId,
          userId: req.user!.objectId,
          status: 'active',
        });
        if (!mem) throw new ConflictError('Workspace identifier already exists');
        res.status(200).json({ data: existing });
        return;
      }

      const workspace = await WorkspaceModel.create({
        clientId,
        name: body.name,
        type: body.type,
        ownerUserId: req.user!.objectId,
        currency: body.currency,
        locale: body.locale,
        timezone: body.timezone,
      });

      await WorkspaceMembershipModel.create({
        clientId: crypto.randomUUID(),
        workspaceId: clientId,
        userId: req.user!.objectId,
        invitedEmail: req.user!.email,
        role: 'owner',
        status: 'active',
        invitedByUserId: req.user!.objectId,
        acceptedAt: new Date(),
      });

      await SubscriptionEntitlementModel.create({
        workspaceId: clientId,
        planTier: 'cloud-individual',
        status: 'active',
      });

      res.status(201).json({
        data: {
          ...workspace.toObject(),
          ownerUserId: String(workspace.ownerUserId),
          myRole: 'owner',
          createdAt: workspace.createdAt.toISOString(),
          updatedAt: workspace.updatedAt.toISOString(),
          deletedAt: null,
        },
      });
    })
  );

  router.patch(
    '/workspaces/:wid',
    requireAuth,
    requireWorkspaceRole('admin'),
    validateBody(
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        type: z.enum(['personal', 'household']).optional(),
        currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
        locale: z.string().trim().min(2).max(20).optional(),
        timezone: z.string().trim().min(2).max(60).optional(),
        settings: workspaceSettingsSchema.optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const ws = req.workspace!;
      const patch = req.body as Record<string, unknown>;
      if (typeof patch.name === 'string') ws.name = patch.name;
      if (patch.type === 'personal' || patch.type === 'household') ws.type = patch.type;
      if (typeof patch.currency === 'string') ws.currency = patch.currency;
      if (typeof patch.locale === 'string') ws.locale = patch.locale;
      if (typeof patch.timezone === 'string') ws.timezone = patch.timezone;
      if (patch.settings) {
        const s = patch.settings as {
          health?: typeof ws.settings.health;
          ai?: typeof ws.settings.ai;
        };
        ws.settings = {
          health: s.health ?? ws.settings.health,
          ai: s.ai ?? ws.settings.ai,
        };
      }
      await ws.save();
      res.json({
        data: {
          ...ws.toObject(),
          ownerUserId: String(ws.ownerUserId),
          createdAt: ws.createdAt.toISOString(),
          updatedAt: ws.updatedAt.toISOString(),
        },
      });
    })
  );

  router.delete(
    '/workspaces/:wid',
    requireAuth,
    requireWorkspaceRole('owner'),
    validateBody(z.object({ password: z.string().min(1) })),
    asyncHandler(async (req, res) => {
      const user = await UserModel.findById(req.user!.id).select('+passwordHash');
      if (!user) throw new NotFoundError('User not found');
      if (!user.passwordHash) {
        throw new UnauthorizedError('Set an account password before deleting a workspace');
      }
      const ok = await bcrypt.compare((req.body as { password: string }).password, user.passwordHash);
      if (!ok) throw new UnauthorizedError('Incorrect password', 'INVALID_CREDENTIALS');

      req.workspace!.deletedAt = new Date();
      await req.workspace!.save();
      res.status(204).end();
    })
  );

  // ---- Household Membership & Invitations ----
  router.get(
    '/workspaces/:wid/members',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const members = await WorkspaceMembershipModel.find({
        workspaceId: req.workspace!.clientId,
        status: { $in: ['active', 'invited'] },
      })
        .populate('userId', 'name email')
        .lean();

      res.json({
        data: members.map((m) => {
          const populated = m.userId as unknown as { _id: unknown; name: string; email: string } | null;
          return {
            clientId: m.clientId,
            workspaceId: m.workspaceId,
            userId: populated ? String(populated._id) : null,
            name: populated?.name ?? null,
            invitedEmail: m.invitedEmail,
            role: m.role,
            status: m.status,
            acceptedAt: m.acceptedAt ? m.acceptedAt.toISOString() : null,
            inviteExpiresAt: m.inviteExpiresAt ? m.inviteExpiresAt.toISOString() : null,
          };
        }),
      });
    })
  );

  router.post(
    '/workspaces/:wid/members',
    requireAuth,
    requireWorkspaceRole('admin'),
    validateBody(inviteMemberInputSchema),
    asyncHandler(async (req, res) => {
      const { email, role } = req.body as z.infer<typeof inviteMemberInputSchema>;
      const normalized = email.toLowerCase();
      const wsId = req.workspace!.clientId;

      const existingUser = await UserModel.findOne({ email: normalized });
      if (existingUser) {
        const alreadyActive = await WorkspaceMembershipModel.findOne({
          workspaceId: wsId,
          userId: existingUser._id,
          status: 'active',
        });
        if (alreadyActive) {
          throw new ConflictError('User is already an active workspace member', 'ALREADY_MEMBER');
        }
      }

      const rawInviteToken = generateRandomToken(24);
      const inviteRecord = await WorkspaceMembershipModel.create({
        clientId: crypto.randomUUID(),
        workspaceId: wsId,
        userId: null,
        invitedEmail: normalized,
        role,
        status: 'invited',
        inviteTokenHash: sha256Hex(rawInviteToken),
        inviteExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        invitedByUserId: req.user!.objectId,
      });

      const inviteUrl = `${env.CLIENT_URL}/household?inviteToken=${rawInviteToken}`;
      const mailResult = await mailProvider.send({
        to: normalized,
        subject: `Invitation to join "${req.workspace!.name}" on LIFTO`,
        text: `You have been invited as ${role} to "${req.workspace!.name}". Open: ${inviteUrl}`,
        html: `<p>You have been invited as <strong>${role}</strong> to <strong>${req.workspace!.name}</strong>.</p><p><a href="${inviteUrl}">Accept invitation</a></p>`,
      });

      res.status(201).json({
        data: {
          clientId: inviteRecord.clientId,
          workspaceId: inviteRecord.workspaceId,
          userId: null,
          name: null,
          invitedEmail: inviteRecord.invitedEmail,
          role: inviteRecord.role,
          status: inviteRecord.status,
          inviteExpiresAt: inviteRecord.inviteExpiresAt?.toISOString() ?? null,
        },
        emailDispatch: { delivered: mailResult.delivered, provider: mailResult.provider },
      });
    })
  );

  router.post(
    '/workspaces/invites/accept',
    requireAuth,
    requireVerifiedEmail,
    validateBody(z.object({ token: z.string().min(10) })),
    asyncHandler(async (req, res) => {
      const { token } = req.body as { token: string };
      const tokenHash = sha256Hex(token);
      const invite = await WorkspaceMembershipModel.findOne({
        inviteTokenHash: tokenHash,
        status: 'invited',
        inviteExpiresAt: { $gt: new Date() },
      }).select('+inviteTokenHash');

      if (!invite) {
        throw new BadRequestError('Invitation is invalid or expired', 'INVITE_INVALID');
      }

      if (invite.invitedEmail !== req.user!.email.toLowerCase()) {
        throw new ForbiddenError(
          'This invitation belongs to a different email address',
          'INVITE_EMAIL_MISMATCH'
        );
      }

      // Race-safe conditional update
      const updated = await WorkspaceMembershipModel.findOneAndUpdate(
        {
          _id: invite._id,
          status: 'invited',
        },
        {
          $set: {
            userId: req.user!.objectId,
            status: 'active',
            inviteTokenHash: null,
            acceptedAt: new Date(),
          },
        },
        { new: true }
      );

      if (!updated) {
        throw new ConflictError('Invitation has already been processed', 'INVITE_ALREADY_USED');
      }

      res.json({
        data: {
          clientId: updated.clientId,
          workspaceId: updated.workspaceId,
          userId: String(updated.userId),
          invitedEmail: updated.invitedEmail,
          role: updated.role,
          status: updated.status,
          acceptedAt: updated.acceptedAt?.toISOString() ?? null,
        },
      });
    })
  );

  router.patch(
    '/workspaces/:wid/members/:uid',
    requireAuth,
    requireWorkspaceRole('admin'),
    validateBody(z.object({ role: z.enum(['admin', 'editor', 'viewer']) })),
    asyncHandler(async (req, res) => {
      const targetUserId = req.params.uid;
      const targetMembership = await WorkspaceMembershipModel.findOne({
        workspaceId: req.workspace!.clientId,
        $or: [{ clientId: targetUserId }, { userId: targetUserId }],
        status: { $in: ['active', 'invited'] },
      });

      if (!targetMembership) throw new NotFoundError('Membership not found');
      if (targetMembership.role === 'owner') {
        throw new ForbiddenError('Cannot demote workspace owner; use ownership transfer');
      }

      targetMembership.role = (req.body as { role: 'admin' | 'editor' | 'viewer' }).role;
      await targetMembership.save();

      res.json({
        data: {
          clientId: targetMembership.clientId,
          role: targetMembership.role,
          status: targetMembership.status,
        },
      });
    })
  );

  router.delete(
    '/workspaces/:wid/members/:uid',
    requireAuth,
    requireWorkspaceRole('admin'),
    asyncHandler(async (req, res) => {
      const targetId = req.params.uid;
      const targetMembership = await WorkspaceMembershipModel.findOne({
        workspaceId: req.workspace!.clientId,
        $or: [{ clientId: targetId }, { userId: targetId }],
        status: { $in: ['active', 'invited'] },
      });
      if (!targetMembership) throw new NotFoundError('Membership not found');
      if (targetMembership.role === 'owner') {
        throw new ForbiddenError('Cannot remove the workspace owner');
      }

      targetMembership.status = 'revoked';
      targetMembership.revokedAt = new Date();
      targetMembership.inviteTokenHash = null;
      await targetMembership.save();
      res.status(204).end();
    })
  );

  router.post(
    '/workspaces/:wid/transfer-ownership',
    requireAuth,
    requireWorkspaceRole('owner'),
    validateBody(z.object({ targetUserId: z.string().min(1), password: z.string().min(1) })),
    asyncHandler(async (req, res) => {
      const { targetUserId, password } = req.body as { targetUserId: string; password: string };
      const ownerUser = await UserModel.findById(req.user!.id).select('+passwordHash');
      if (
        !ownerUser ||
        !ownerUser.passwordHash ||
        !(await bcrypt.compare(password, ownerUser.passwordHash))
      ) {
        throw new UnauthorizedError('Password confirmation failed');
      }

      const targetMembership = await WorkspaceMembershipModel.findOne({
        workspaceId: req.workspace!.clientId,
        userId: targetUserId,
        status: 'active',
      });
      if (!targetMembership) {
        throw new NotFoundError('Target active member not found');
      }

      req.workspace!.ownerUserId = targetMembership.userId!;
      await req.workspace!.save();

      req.membership!.role = 'admin';
      await req.membership!.save();

      targetMembership.role = 'owner';
      await targetMembership.save();

      res.json({ transferred: true, newOwnerUserId: targetUserId });
    })
  );

  return router;
}
