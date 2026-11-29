import { NextFunction, Request, Response } from "express";
import { EncounterStatus } from "@/generated/tenant-client";
import { clinicalService } from "@/modules/clinical/clinical.service";

function viewerOf(req: Request) {
  return { userId: req.auth!.userId, roles: req.auth!.roles };
}

export const clinicalController = {
  async startEncounter(req: Request, res: Response, next: NextFunction) {
    try {
      const encounter = await clinicalService.startEncounter(req.auth!.organizationId, viewerOf(req), req.body);
      res.status(201).json({ data: encounter });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const { patientId, doctorId, status } = req.query;
      const encounters = await clinicalService.listEncounters(req.auth!.organizationId, {
        patientId: typeof patientId === "string" ? patientId : undefined,
        doctorId: typeof doctorId === "string" ? doctorId : undefined,
        status: typeof status === "string" ? (status as EncounterStatus) : undefined,
      });
      res.json({ data: encounters });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const encounter = await clinicalService.findEncounterById(req.params.id, req.auth!.organizationId);
      if (!encounter) {
        res.status(404).json({ error: "Encounter not found" });
        return;
      }
      res.json({ data: encounter });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const encounter = await clinicalService.updateEncounter(
        req.params.id,
        req.auth!.organizationId,
        req.body,
        viewerOf(req),
      );
      res.json({ data: encounter });
    } catch (err) {
      next(err);
    }
  },

  async complete(req: Request, res: Response, next: NextFunction) {
    try {
      const encounter = await clinicalService.completeEncounter(req.params.id, req.auth!.organizationId, viewerOf(req));
      res.json({ data: encounter });
    } catch (err) {
      next(err);
    }
  },

  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const encounter = await clinicalService.cancelEncounter(req.params.id, req.auth!.organizationId, viewerOf(req));
      res.json({ data: encounter });
    } catch (err) {
      next(err);
    }
  },

  async recordFinding(req: Request, res: Response, next: NextFunction) {
    try {
      const finding = await clinicalService.recordFinding(
        req.params.id,
        req.auth!.organizationId,
        req.body,
        viewerOf(req),
      );
      res.status(201).json({ data: finding });
    } catch (err) {
      next(err);
    }
  },

  async listFindings(req: Request, res: Response, next: NextFunction) {
    try {
      const findings = await clinicalService.listFindings(req.params.id, req.auth!.organizationId);
      res.json({ data: findings });
    } catch (err) {
      next(err);
    }
  },

  async recordDiagnosis(req: Request, res: Response, next: NextFunction) {
    try {
      const diagnosis = await clinicalService.recordDiagnosis(
        req.params.id,
        req.auth!.organizationId,
        req.body,
        viewerOf(req),
      );
      res.status(201).json({ data: diagnosis });
    } catch (err) {
      next(err);
    }
  },

  async listDiagnoses(req: Request, res: Response, next: NextFunction) {
    try {
      const diagnoses = await clinicalService.listDiagnoses(req.params.id, req.auth!.organizationId);
      res.json({ data: diagnoses });
    } catch (err) {
      next(err);
    }
  },

  async listFindingCatalog(req: Request, res: Response, next: NextFunction) {
    try {
      const catalog = await clinicalService.listFindingCatalog(req.auth!.organizationId);
      res.json({ data: catalog });
    } catch (err) {
      next(err);
    }
  },

  async createFindingCatalogEntry(req: Request, res: Response, next: NextFunction) {
    try {
      const entry = await clinicalService.createFindingCatalogEntry(req.auth!.organizationId, req.body);
      res.status(201).json({ data: entry });
    } catch (err) {
      next(err);
    }
  },

  async listDiagnosisCatalog(req: Request, res: Response, next: NextFunction) {
    try {
      const catalog = await clinicalService.listDiagnosisCatalog(req.auth!.organizationId);
      res.json({ data: catalog });
    } catch (err) {
      next(err);
    }
  },

  async createDiagnosisCatalogEntry(req: Request, res: Response, next: NextFunction) {
    try {
      const entry = await clinicalService.createDiagnosisCatalogEntry(req.auth!.organizationId, req.body);
      res.status(201).json({ data: entry });
    } catch (err) {
      next(err);
    }
  },
};
