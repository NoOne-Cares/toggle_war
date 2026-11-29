import { Router } from "express";
import { authController } from "@/modules/auth/auth.controller";
import { validate } from "@/middlewares/validate";
import { authenticate } from "@/middlewares/authenticate";
import {
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyOtpSchema,
} from "@/modules/auth/auth.validation";

export const authRouter = Router();

authRouter.post("/register", validate(registerSchema), authController.register);
authRouter.post("/verify-otp", validate(verifyOtpSchema), authController.verifyOtp);
authRouter.post("/resend-otp", validate(resendOtpSchema), authController.resendOtp);
authRouter.post("/forgot-password", validate(forgotPasswordSchema), authController.forgotPassword);
authRouter.post("/reset-password", validate(resetPasswordSchema), authController.resetPassword);
authRouter.post("/login", validate(loginSchema), authController.login);
authRouter.post("/refresh", validate(refreshSchema), authController.refresh);
authRouter.post("/logout", validate(logoutSchema), authController.logout);
authRouter.get("/me", authenticate, authController.me);
