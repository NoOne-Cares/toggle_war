import express, { Router } from "express";
import { subscriptionController } from "@/modules/subscription/subscription.controller";
import { authenticate } from "@/middlewares/authenticate";
import { requireRole } from "@/middlewares/require-role";
import { validate } from "@/middlewares/validate";
import { validateQuery } from "@/middlewares/validate-query";
import { DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { buyAddonSchema, checkoutSchema, pricingQuerySchema } from "@/modules/subscription/subscription.validation";

// Mounted at /subscription. Stays reachable while an org is read-only or
// locked (see SUBSCRIPTION_ALLOWLIST in authenticate.ts) — it's how they pay.
export const subscriptionRouter = Router();
subscriptionRouter.use(authenticate);
// Every role: the plan's feature flags and access state, for the app shell.
subscriptionRouter.get("/entitlements", subscriptionController.entitlements);
// Everything else is Org Admin only: billing is the owner's call.
subscriptionRouter.use(requireRole(DEFAULT_ADMIN_ROLE));
subscriptionRouter.get("/", subscriptionController.overview);
subscriptionRouter.get("/plans", subscriptionController.plans);
subscriptionRouter.get("/invoices", subscriptionController.invoices);
subscriptionRouter.post("/checkout", validate(checkoutSchema), subscriptionController.checkout);
subscriptionRouter.post("/change-plan", validate(checkoutSchema), subscriptionController.changePlan);
subscriptionRouter.post("/cancel", subscriptionController.cancel);
subscriptionRouter.post("/addons", validate(buyAddonSchema), subscriptionController.buyAddon);
subscriptionRouter.delete("/addons/:id", subscriptionController.cancelAddon);

// Mounted at /pricing — public.
export const pricingRouter = Router();
pricingRouter.get("/", validateQuery(pricingQuerySchema), subscriptionController.publicPricing);

// Mounted in app.ts BEFORE express.json(): the signature is over the raw
// bytes, so the body must reach the handler unparsed.
export const razorpayWebhookHandler = [
  express.raw({ type: "application/json", limit: "1mb" }),
  subscriptionController.razorpayWebhook,
];
