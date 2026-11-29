import { Router } from "express";
import { platformAuthController } from "@/modules/platform-auth/platform-auth.controller";
import { validate } from "@/middlewares/validate";
import { authenticatePlatform } from "@/middlewares/authenticate-platform";
import {
  platformLoginSchema,
  platformLogoutSchema,
  platformRefreshSchema,
} from "@/modules/platform-auth/platform-auth.validation";

export const platformAuthRouter = Router();

platformAuthRouter.post("/login", validate(platformLoginSchema), platformAuthController.login);
platformAuthRouter.post("/refresh", validate(platformRefreshSchema), platformAuthController.refresh);
platformAuthRouter.post("/logout", validate(platformLogoutSchema), platformAuthController.logout);
platformAuthRouter.get("/me", authenticatePlatform, platformAuthController.me);
