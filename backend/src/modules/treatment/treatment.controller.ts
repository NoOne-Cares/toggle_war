import { NextFunction, Request, Response } from "express";
import { TreatmentPlanStatus } from "@/generated/tenant-client";
import { treatmentService } from "@/modules/treatment/treatment.service";
import { treatmentImageService } from "@/modules/treatment/treatment-image.service";

export const treatmentController = {
  async listProcedureCatalog(req: Request, res: Response, next: NextFunction) {
    try {
      const catalog = await treatmentService.listProcedureCatalog(req.auth!.organizationId);
      res.json({ data: catalog });
    } catch (err) {
      next(err);
    }
  },

  async createProcedureCatalogEntry(req: Request, res: Response, next: NextFunction) {
    try {
      const entry = await treatmentService.createProcedureCatalogEntry(req.auth!.organizationId, req.body);
      res.status(201).json({ data: entry });
    } catch (err) {
      next(err);
    }
  },

  async createPlan(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await treatmentService.createTreatmentPlan(req.auth!.organizationId, req.auth!.userId, req.body);
      res.status(201).json({ data: plan });
    } catch (err) {
      next(err);
    }
  },

  async listPlans(req: Request, res: Response, next: NextFunction) {
    try {
      const { patientId, status } = req.query;
      const plans = await treatmentService.listTreatmentPlans(req.auth!.organizationId, {
        patientId: typeof patientId === "string" ? patientId : undefined,
        status: typeof status === "string" ? (status as TreatmentPlanStatus) : undefined,
      });
      res.json({ data: plans });
    } catch (err) {
      next(err);
    }
  },

  async getPlanById(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await treatmentService.findTreatmentPlanById(req.params.id, req.auth!.organizationId);
      if (!plan) {
        res.status(404).json({ error: "Treatment plan not found" });
        return;
      }
      res.json({ data: plan });
    } catch (err) {
      next(err);
    }
  },

  async updatePlan(req: Request, res: Response, next: NextFunction) {
    try {
      const plan = await treatmentService.updateTreatmentPlan(req.params.id, req.auth!.organizationId, req.body);
      res.json({ data: plan });
    } catch (err) {
      next(err);
    }
  },

  async addPlanItem(req: Request, res: Response, next: NextFunction) {
    try {
      const item = await treatmentService.addPlanItem(
        req.params.id,
        req.auth!.organizationId,
        req.auth!.userId,
        req.body,
      );
      res.status(201).json({ data: item });
    } catch (err) {
      next(err);
    }
  },

  async updatePlanItem(req: Request, res: Response, next: NextFunction) {
    try {
      const item = await treatmentService.updatePlanItem(req.params.itemId, req.auth!.organizationId, req.body);
      res.json({ data: item });
    } catch (err) {
      next(err);
    }
  },

  // The doctor viewing a multi-phase plan picks a date (and optionally a
  // time) for the next visit; this books it — through AppointmentService.book(),
  // the one shared booking path — against the caller themselves as the
  // treating doctor, and links every item in that phase to the result.
  async bookPhaseAppointment(req: Request, res: Response, next: NextFunction) {
    try {
      const phase = Number(req.params.phase);
      if (!Number.isInteger(phase) || phase < 1) {
        res.status(400).json({ error: "phase must be a positive integer" });
        return;
      }

      const result = await treatmentService.bookPhaseAppointment(
        req.params.id,
        req.auth!.organizationId,
        phase,
        req.auth!.userId,
        req.auth!.roles,
        req.body,
      );
      res.status(201).json({ data: result });
    } catch (err) {
      next(err);
    }
  },

  // ---- Images (X-rays / patient photos) on a plan item ----

  async uploadItemImages(req: Request, res: Response, next: NextFunction) {
    try {
      const images = await treatmentImageService.uploadImages(
        req.auth!.organizationId,
        req.params.itemId,
        { userId: req.auth!.userId, roles: req.auth!.roles },
        (req.files as Express.Multer.File[] | undefined) ?? [],
        req.body,
      );
      res.status(201).json({ data: images });
    } catch (err) {
      next(err);
    }
  },

  async listItemImages(req: Request, res: Response, next: NextFunction) {
    try {
      const images = await treatmentImageService.listItemImages(req.auth!.organizationId, req.params.itemId);
      res.json({ data: images });
    } catch (err) {
      next(err);
    }
  },

  async listPlanImages(req: Request, res: Response, next: NextFunction) {
    try {
      const images = await treatmentImageService.listPlanImages(req.auth!.organizationId, req.params.id);
      res.json({ data: images });
    } catch (err) {
      next(err);
    }
  },

  async updateItemImage(req: Request, res: Response, next: NextFunction) {
    try {
      const image = await treatmentImageService.updateImage(
        req.auth!.organizationId,
        req.params.itemId,
        req.params.imageId,
        req.body,
      );
      res.json({ data: image });
    } catch (err) {
      next(err);
    }
  },

  async deleteItemImage(req: Request, res: Response, next: NextFunction) {
    try {
      await treatmentImageService.deleteImage(req.auth!.organizationId, req.params.itemId, req.params.imageId, {
        userId: req.auth!.userId,
        roles: req.auth!.roles,
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
