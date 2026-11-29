import { NextFunction, Request, Response } from "express";
import { Prisma } from "@/generated/control-client";
import { subscriptionService } from "@/modules/subscription/subscription.service";
import { pricingService } from "@/modules/subscription/pricing.service";
import { handleRazorpayWebhook } from "@/modules/subscription/subscription.webhook";

export const subscriptionController = {
  async entitlements(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.getEntitlements(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  async overview(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.getOverview(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  async plans(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await pricingService.catalogForOrganization(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  async checkout(req: Request, res: Response, next: NextFunction) {
    try {
      res.status(201).json({ data: await subscriptionService.createCheckout(req.auth!.organizationId, req.body.planCode) });
    } catch (err) {
      next(err);
    }
  },

  async changePlan(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.changePlan(req.auth!.organizationId, req.body.planCode) });
    } catch (err) {
      next(err);
    }
  },

  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.cancel(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  async buyAddon(req: Request, res: Response, next: NextFunction) {
    try {
      const { addonCode, quantity } = req.body;
      res.status(201).json({ data: await subscriptionService.buyAddon(req.auth!.organizationId, addonCode, quantity) });
    } catch (err) {
      next(err);
    }
  },

  async cancelAddon(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.cancelAddon(req.auth!.organizationId, req.params.id) });
    } catch (err) {
      next(err);
    }
  },

  async invoices(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await subscriptionService.listInvoices(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  // Public price list for the marketing site.
  async publicPricing(_req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await pricingService.publicCatalog(res.locals.query.country) });
    } catch (err) {
      next(err);
    }
  },

  async razorpayWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      await handleRazorpayWebhook(
        req.body as Buffer,
        req.header("x-razorpay-signature"),
        req.header("x-razorpay-event-id"),
      );
      res.json({ status: "ok" });
    } catch (err) {
      // Two deliveries of the same event racing: the other one won.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        res.json({ status: "duplicate" });
        return;
      }
      next(err);
    }
  },
};
