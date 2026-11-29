import { Router } from "express";
import { userController } from "@/modules/user/user.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { validate } from "@/middlewares/validate";
import { uploadSinglePhoto } from "@/middlewares/upload";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import {
  addRoleSchema,
  changeRoleSchema,
  updateDoctorProfileSchema,
  updateProfileSchema,
} from "@/modules/user/user.validation";

export const userRouter = Router();

userRouter.use(authenticate);
userRouter.get("/", userController.list);
// Must come before /:id or "doctors"/"me" would be parsed as a user id.
userRouter.get("/doctors", userController.listDoctors);
// uploadSinglePhoto only kicks in for multipart/form-data requests (a plain
// JSON PATCH passes straight through) — see upload.ts.
userRouter.patch(
  "/me",
  uploadSinglePhoto("photo"),
  validate(updateProfileSchema),
  userController.updateMyProfile,
);
userRouter.get("/:id", requireRole(DEFAULT_ADMIN_ROLE), userController.getById);
userRouter.post(
  "/:id/roles",
  requireRole(DEFAULT_ADMIN_ROLE),
  validate(addRoleSchema),
  userController.addRole,
);
userRouter.patch(
  "/:id/role",
  requireRole(DEFAULT_ADMIN_ROLE),
  validate(changeRoleSchema),
  userController.changeRole,
);
// Self-or-Org-Admin access is checked inside the controller since it
// depends on whether :id matches the caller, not on the caller's role alone.
userRouter.patch(
  "/:id/doctor-profile",
  validate(updateDoctorProfileSchema),
  userController.updateDoctorProfile,
);
// Soft-deletes the user (never their own account — see user.service.ts).
userRouter.delete("/:id", requireRole(DEFAULT_ADMIN_ROLE), userController.deleteUser);
