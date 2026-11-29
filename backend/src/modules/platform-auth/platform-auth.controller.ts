import { NextFunction, Request, Response } from "express";
import { platformAuthService } from "@/modules/platform-auth/platform-auth.service";
import { AppError } from "@/middlewares/error-handler";

function requestMeta(req: Request) {
  return { userAgent: req.headers["user-agent"], ip: req.ip };
}

export const platformAuthController = {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await platformAuthService.login(req.body, requestMeta(req));
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await platformAuthService.refresh(req.body.refreshToken, requestMeta(req));
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await platformAuthService.logout(req.body.refreshToken);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      const admin = await platformAuthService.findById(req.platformAuth!.superAdminId);
      if (!admin) {
        throw new AppError("Super admin not found", 404);
      }
      res.json({ data: admin });
    } catch (err) {
      next(err);
    }
  },
};
