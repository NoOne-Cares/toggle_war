import { AsyncLocalStorage } from "node:async_hooks";
import { NextFunction, Request, Response } from "express";

export interface RequestContext {
  ip?: string;
  userAgent?: string;
  userId?: string;
  superAdminId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction) {
  storage.run({ ip: req.ip, userAgent: req.headers["user-agent"] }, next);
}

export function getRequestContext(): RequestContext {
  return storage.getStore() ?? {};
}

// Mutates the current request's store; a no-op outside a request (workers, scripts).
export function setRequestActor(actor: { userId?: string; superAdminId?: string }) {
  const store = storage.getStore();
  if (store) Object.assign(store, actor);
}
