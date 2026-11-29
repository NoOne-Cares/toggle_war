import { NextFunction, Request, Response } from "express";
import { billingService } from "@/modules/billing/billing.service";

export const billingController = {
  async recordPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const payment = await billingService.recordPayment(
        req.auth!.organizationId,
        req.params.patientId,
        req.auth!.userId,
        req.body,
      );
      res.status(201).json({ data: payment });
    } catch (err) {
      next(err);
    }
  },

  async listPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const { treatmentPlanId } = req.query;
      const payments = await billingService.listPayments(
        req.auth!.organizationId,
        req.params.patientId,
        typeof treatmentPlanId === "string" ? treatmentPlanId : undefined,
      );
      res.json({ data: payments });
    } catch (err) {
      next(err);
    }
  },

  async getBalance(req: Request, res: Response, next: NextFunction) {
    try {
      const { treatmentPlanId } = req.query;
      const balance = await billingService.getBalance(
        req.auth!.organizationId,
        req.params.patientId,
        typeof treatmentPlanId === "string" ? treatmentPlanId : undefined,
      );
      res.json({ data: balance });
    } catch (err) {
      next(err);
    }
  },
};
