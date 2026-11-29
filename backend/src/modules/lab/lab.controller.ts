import { NextFunction, Request, Response } from "express";
import { LabCaseStatus, LabTreatmentType } from "@/generated/tenant-client";
import { parsePaginationQuery } from "@/lib/pagination";
import { labService, Viewer } from "@/modules/lab/lab.service";
import { getFormSchema, listTreatmentTypes } from "@/modules/lab/lab.specs";
import { LAB_CASE_STATUSES, LAB_TREATMENT_TYPES } from "@/modules/lab/lab.validation";

function viewerFrom(req: Request): Viewer {
  return { userId: req.auth!.userId, roles: req.auth!.roles };
}

function queryString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isTreatmentType(value: unknown): value is LabTreatmentType {
  return typeof value === "string" && (LAB_TREATMENT_TYPES as readonly string[]).includes(value);
}

function isCaseStatus(value: unknown): value is LabCaseStatus {
  return typeof value === "string" && (LAB_CASE_STATUSES as readonly string[]).includes(value);
}

export const labController = {
  // ---- Catalog ----

  async listItems(req: Request, res: Response, next: NextFunction) {
    try {
      const { treatmentType, includeInactive } = req.query;
      const items = await labService.listItems(req.auth!.organizationId, {
        treatmentType: isTreatmentType(treatmentType) ? treatmentType : undefined,
        includeInactive: includeInactive === "true",
      });
      res.json({ data: items });
    } catch (err) {
      next(err);
    }
  },

  async createItem(req: Request, res: Response, next: NextFunction) {
    try {
      const item = await labService.createItem(req.auth!.organizationId, req.body);
      res.status(201).json({ data: item });
    } catch (err) {
      next(err);
    }
  },

  async updateItem(req: Request, res: Response, next: NextFunction) {
    try {
      const item = await labService.updateItem(req.params.id, req.auth!.organizationId, req.body);
      res.json({ data: item });
    } catch (err) {
      next(err);
    }
  },

  async listLabs(req: Request, res: Response, next: NextFunction) {
    try {
      const labs = await labService.listLabs(req.auth!.organizationId, req.query.includeInactive === "true");
      res.json({ data: labs });
    } catch (err) {
      next(err);
    }
  },

  async createLab(req: Request, res: Response, next: NextFunction) {
    try {
      const lab = await labService.createLab(req.auth!.organizationId, req.body);
      res.status(201).json({ data: lab });
    } catch (err) {
      next(err);
    }
  },

  async updateLab(req: Request, res: Response, next: NextFunction) {
    try {
      const lab = await labService.updateLab(req.params.id, req.auth!.organizationId, req.body);
      res.json({ data: lab });
    } catch (err) {
      next(err);
    }
  },

  // Without ?treatmentType= returns the list of treatment types to choose
  // from; with it, the full smart-form definition for that type.
  async getFormSchema(req: Request, res: Response, next: NextFunction) {
    try {
      const { treatmentType } = req.query;
      if (treatmentType === undefined) {
        res.json({ data: listTreatmentTypes() });
        return;
      }
      if (!isTreatmentType(treatmentType)) {
        res.status(400).json({ error: `treatmentType must be one of: ${LAB_TREATMENT_TYPES.join(", ")}` });
        return;
      }
      res.json({ data: getFormSchema(treatmentType) });
    } catch (err) {
      next(err);
    }
  },

  // ---- Cases ----

  async createCase(req: Request, res: Response, next: NextFunction) {
    try {
      const labCase = await labService.createCase(req.auth!.organizationId, viewerFrom(req), req.body);
      res.status(201).json({ data: labCase });
    } catch (err) {
      next(err);
    }
  },

  async listCases(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, doctorId, labId, unassigned, belowCost } = req.query;
      if (status !== undefined && !isCaseStatus(status)) {
        res.status(400).json({ error: `status must be one of: ${LAB_CASE_STATUSES.join(", ")}` });
        return;
      }
      const result = await labService.listCases(
        req.auth!.organizationId,
        viewerFrom(req),
        parsePaginationQuery(req.query),
        {
          status: status as LabCaseStatus | undefined,
          // Mounted at both /lab/cases and /patients/:patientId/lab-cases.
          patientId: req.params.patientId ?? queryString(req.query.patientId),
          doctorId: queryString(doctorId),
          labId: queryString(labId),
          unassigned: unassigned === "true",
          belowCost: belowCost === "true",
        },
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },

  async getDefaults(req: Request, res: Response, next: NextFunction) {
    try {
      const patientId = queryString(req.query.patientId);
      if (!patientId) {
        res.status(400).json({ error: "patientId query parameter is required" });
        return;
      }
      const defaults = await labService.getDefaults(
        req.auth!.organizationId,
        viewerFrom(req),
        patientId,
        queryString(req.query.labItemId),
      );
      res.json({ data: defaults });
    } catch (err) {
      next(err);
    }
  },

  async getCase(req: Request, res: Response, next: NextFunction) {
    try {
      const labCase = await labService.getCase(req.params.id, req.auth!.organizationId, viewerFrom(req));
      res.json({ data: labCase });
    } catch (err) {
      next(err);
    }
  },

  async updateCase(req: Request, res: Response, next: NextFunction) {
    try {
      const labCase = await labService.updateCase(req.params.id, req.auth!.organizationId, viewerFrom(req), req.body);
      res.json({ data: labCase });
    } catch (err) {
      next(err);
    }
  },

  async changeStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const labCase = await labService.changeStatus(req.params.id, req.auth!.organizationId, viewerFrom(req), req.body);
      res.json({ data: labCase });
    } catch (err) {
      next(err);
    }
  },

  async assignLab(req: Request, res: Response, next: NextFunction) {
    try {
      const labCase = await labService.assignLab(req.params.id, req.auth!.organizationId, viewerFrom(req), req.body);
      res.json({ data: labCase });
    } catch (err) {
      next(err);
    }
  },

  async recordLabPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const payment = await labService.recordLabPayment(
        req.params.id,
        req.auth!.organizationId,
        viewerFrom(req),
        req.body,
      );
      res.status(201).json({ data: payment });
    } catch (err) {
      next(err);
    }
  },

  async listLabPayments(req: Request, res: Response, next: NextFunction) {
    try {
      const payments = await labService.listLabPayments(req.params.id, req.auth!.organizationId, viewerFrom(req));
      res.json({ data: payments });
    } catch (err) {
      next(err);
    }
  },
};
