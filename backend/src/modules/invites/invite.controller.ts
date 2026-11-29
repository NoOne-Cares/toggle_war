import { NextFunction, Request, Response } from "express";
import { inviteService } from "@/modules/invites/invite.service";
import { authService } from "@/modules/auth/auth.service";
import { emailQueue } from "@/queues/jobs/email.job";
import { env } from "@/config/env";

export const inviteController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const { invite, rawToken } = await inviteService.createInvite(
        req.auth!.organizationId,
        req.auth!.userId,
        req.body,
      );

      const acceptUrl = `${env.appUrl}/invites/accept?token=${rawToken}`;
      await emailQueue.add("invite", {
        to: invite.email,
        subject: "You've been invited to join a clinic on Predent",
        body: `You've been invited to join as ${req.body.role}. Accept your invite: ${acceptUrl}`,
      });

      res.status(201).json({ data: { id: invite.id, email: invite.email, expiresAt: invite.expiresAt } });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const invites = await inviteService.listPendingInvites(req.auth!.organizationId);
      res.json({ data: invites });
    } catch (err) {
      next(err);
    }
  },

  async accept(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, organizationId } = await inviteService.acceptInvite(req.body);
      const { roles, ...tokens } = await authService.issueTokens(organizationId, user.id);
      res.status(201).json({ data: { user: authService.sanitizeUser(user, roles), ...tokens } });
    } catch (err) {
      next(err);
    }
  },

  async revoke(req: Request, res: Response, next: NextFunction) {
    try {
      await inviteService.revokeInvite(req.auth!.organizationId, req.params.id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
