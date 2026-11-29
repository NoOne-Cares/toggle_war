import { Router } from "express";
import { inviteController } from "@/modules/invites/invite.controller";
import { validate } from "@/middlewares/validate";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { acceptInviteSchema, createInviteSchema } from "@/modules/invites/invite.validation";

export const inviteRouter = Router();

inviteRouter.post("/accept", validate(acceptInviteSchema), inviteController.accept);

inviteRouter.use(authenticate);
inviteRouter.post("/", requireRole(DEFAULT_ADMIN_ROLE), validate(createInviteSchema), inviteController.create);
inviteRouter.get("/", requireRole(DEFAULT_ADMIN_ROLE), inviteController.list);
inviteRouter.delete("/:id", requireRole(DEFAULT_ADMIN_ROLE), inviteController.revoke);
