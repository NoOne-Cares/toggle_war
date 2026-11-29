import { NextFunction, Request, Response } from "express";
import { adminService } from "@/modules/admin/admin.service";
import { AppError } from "@/middlewares/error-handler";

export const adminController = {
  async listOrganizations(_req: Request, res: Response, next: NextFunction) {
    try {
      const organizations = await adminService.listOrganizations();
      res.json({ data: organizations });
    } catch (err) {
      next(err);
    }
  },

  async getOrganization(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      res.json({ data: organization });
    } catch (err) {
      next(err);
    }
  },

  async updateOrganizationStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      const updated = await adminService.updateOrganizationStatus(req.params.id, req.body.status);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  },

  async deleteOrganization(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      await adminService.softDeleteOrganization(req.params.id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async listOrganizationUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      const users = await adminService.listUsersInOrganization(req.params.id);
      res.json({ data: users });
    } catch (err) {
      next(err);
    }
  },

  async listPlans(_req: Request, res: Response, next: NextFunction) {
    try {
      const plans = await adminService.listPlans();
      res.json({ data: plans.map((p) => ({ ...p, storageLimitBytes: p.storageLimitBytes?.toString() ?? null })) });
    } catch (err) {
      next(err);
    }
  },

  async assignPlan(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      const updated = await adminService.assignPlan(req.params.id, req.body.planId, req.body.paidThrough ?? null);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  },

  async extendTrial(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      res.json({ data: await adminService.extendTrial(req.params.id, req.body.days) });
    } catch (err) {
      next(err);
    }
  },

  async setPricingRegion(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await adminService.getOrganization(req.params.id);
      if (!organization) {
        throw new AppError("Organization not found", 404);
      }
      res.json({ data: await adminService.setPricingRegion(req.params.id, req.body.regionCode) });
    } catch (err) {
      next(err);
    }
  },
};
