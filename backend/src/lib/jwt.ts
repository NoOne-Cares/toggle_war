import jwt from "jsonwebtoken";
import { env } from "@/config/env";

export interface TenantAccessTokenPayload {
  type: "tenant";
  sub: string;
  orgId: string;
  roles: string[];
}

export interface PlatformAccessTokenPayload {
  type: "platform";
  sub: string;
}

export function signAccessToken(payload: Omit<TenantAccessTokenPayload, "type">): string {
  return jwt.sign({ ...payload, type: "tenant" }, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn,
  } as jwt.SignOptions);
}

export function verifyAccessToken(token: string): TenantAccessTokenPayload {
  const payload = jwt.verify(token, env.jwt.accessSecret) as TenantAccessTokenPayload;
  if (payload.type !== "tenant") {
    throw new Error("Not a tenant access token");
  }
  return payload;
}

export function signPlatformAccessToken(payload: Omit<PlatformAccessTokenPayload, "type">): string {
  return jwt.sign({ ...payload, type: "platform" }, env.jwt.platformSecret, {
    expiresIn: env.jwt.accessExpiresIn,
  } as jwt.SignOptions);
}

export function verifyPlatformAccessToken(token: string): PlatformAccessTokenPayload {
  const payload = jwt.verify(token, env.jwt.platformSecret) as PlatformAccessTokenPayload;
  if (payload.type !== "platform") {
    throw new Error("Not a platform access token");
  }
  return payload;
}
