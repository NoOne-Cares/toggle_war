import { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "@/lib/jwt";
import { AppError } from "@/middlewares/error-handler";
import { setRequestActor } from "@/lib/request-context";
import { AccessState, entitlementService } from "@/modules/subscription/entitlement.service";
import { SUBSCRIPTION_ERRORS } from "@/modules/subscription/subscription.constants";

// What a read-only or locked org can still reach: paying, and enough of the
// app shell to show the paywall. Paths are relative to /api/v1.
const SUBSCRIPTION_ALLOWLIST: { method?: string; prefix: string }[] = [
  { prefix: "/subscription" },
  { method: "GET", prefix: "/auth/me" },
  { method: "GET", prefix: "/organization" },
];

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isAllowlisted(req: Request): boolean {
  const path = (req.baseUrl + req.path).replace(/^\/api\/v1/, "");
  return SUBSCRIPTION_ALLOWLIST.some(
    (entry) =>
      (!entry.method || entry.method === req.method) && (path === entry.prefix || path.startsWith(`${entry.prefix}/`)),
  );
}

// Subscription enforcement lives here rather than in a separate middleware
// so no tenant router can forget it: every authenticated tenant request
// passes through this check.
function subscriptionDenial(state: AccessState, req: Request): AppError | null {
  if (state === "suspended") {
    return new AppError("This organization's account is suspended", 403, { code: SUBSCRIPTION_ERRORS.suspended });
  }
  if (isAllowlisted(req)) return null;
  if (state === "locked") {
    return new AppError("Your subscription has ended. Renew to continue using the app.", 402, {
      code: SUBSCRIPTION_ERRORS.locked,
    });
  }
  if (state === "read_only" && !READ_METHODS.has(req.method)) {
    return new AppError("Your subscription payment is overdue — the account is read-only until it's paid.", 402, {
      code: SUBSCRIPTION_ERRORS.readOnly,
    });
  }
  return null;
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(new AppError("Missing or invalid Authorization header", 401));
    return;
  }

  const token = header.slice("Bearer ".length);

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    next(new AppError("Invalid or expired token", 401));
    return;
  }

  req.auth = { userId: payload.sub, organizationId: payload.orgId, roles: payload.roles };
  setRequestActor({ userId: payload.sub });

  try {
    const entitlements = await entitlementService.get(payload.orgId);
    req.entitlements = entitlements;
    // Lets the frontend show a renewal banner on any response.
    res.setHeader("X-Subscription-State", entitlements.accessState);
    next(subscriptionDenial(entitlements.accessState, req) ?? undefined);
  } catch (err) {
    next(err);
  }
}
