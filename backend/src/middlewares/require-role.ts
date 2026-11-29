import { NextFunction, Request, Response } from "express";
import { AppError } from "@/middlewares/error-handler";

export function requireRole(...allowedRoles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const roles = req.auth?.roles ?? [];
    if (!roles.some((role) => allowedRoles.includes(role))) {
      next(new AppError("Insufficient permissions", 403));
      return;
    }
    next();
  };
}
