import { NextFunction, Request, Response } from "express";
import { organizationService } from "@/modules/organization/organization.service";

export const organizationController = {
  async getMine(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await organizationService.getMyOrganization(req.auth!.organizationId);
      res.json({ data: organization });
    } catch (err) {
      next(err);
    }
  },

  async updateDetails(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await organizationService.updateDetails(req.auth!.organizationId, req.body);
      res.json({ data: organization });
    } catch (err) {
      next(err);
    }
  },
};
