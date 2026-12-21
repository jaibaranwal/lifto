import type { NextFunction, Request, Response } from 'express';
import { hasMinRole, uuidSchema, type WorkspaceRole } from '@lifto/shared';
import {
  WorkspaceMembershipModel,
  WorkspaceModel,
  type IWorkspace,
  type IWorkspaceMembership,
} from '../models/index.js';
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors.js';

declare global {
  namespace Express {
    interface Request {
      workspace?: IWorkspace;
      membership?: IWorkspaceMembership;
    }
  }
}

export function requireWorkspaceRole(minRole: WorkspaceRole) {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const workspaceId = req.params.wid;
    const validId = uuidSchema.safeParse(workspaceId);
    if (!validId.success) {
      throw new BadRequestError('Invalid workspace identifier', 'INVALID_WORKSPACE_ID');
    }

    const [workspace, membership] = await Promise.all([
      WorkspaceModel.findOne({ clientId: workspaceId, deletedAt: null }),
      WorkspaceMembershipModel.findOne({
        workspaceId,
        userId: req.user.objectId,
        status: 'active',
      }),
    ]);

    if (!workspace || !membership) {
      throw new NotFoundError('Workspace not found');
    }

    if (!hasMinRole(membership.role, minRole)) {
      throw new ForbiddenError(`Requires ${minRole} role or higher`);
    }

    req.workspace = workspace;
    req.membership = membership;
    next();
  });
}
