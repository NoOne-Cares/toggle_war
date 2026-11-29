import { NextFunction, Request, Response } from "express";
import { verifyPlatformAccessToken } from "@/lib/jwt";
import { AppError } from "@/middlewares/error-handler";
import { setRequestActor } from "@/lib/request-context";

export function authenticatePlatform(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(new AppError("Missing or invalid Authorization header", 401));
    return;
  }

  const token = header.slice("Bearer ".length);

  try {
    const payload = verifyPlatformAccessToken(token);
    req.platformAuth = { superAdminId: payload.sub };
    setRequestActor({ superAdminId: payload.sub });
    next();
  } catch {
    next(new AppError("Invalid or expired token", 401));
  }
}
