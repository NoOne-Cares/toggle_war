import { NextFunction, Request, Response } from "express";
import { patientService } from "@/modules/patients/patient.service";
import { AppError } from "@/middlewares/error-handler";
import { parsePaginationQuery } from "@/lib/pagination";
import { recordDemoAction } from "@/modules/demo/demo.tracking";

function viewerOf(req: Request) {
  return { userId: req.auth!.userId, roles: req.auth!.roles };
}

export const patientController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const patient = await patientService.create(req.auth!.organizationId, req.auth!.userId, req.body);
      recordDemoAction(req.auth!.organizationId);
      res.status(201).json({ data: patient });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const search = typeof req.query.q === "string" ? req.query.q : undefined;
      const pagination = parsePaginationQuery(req.query);
      const { data, meta } = await patientService.findAllInOrg(
        req.auth!.organizationId,
        pagination,
        search,
        viewerOf(req),
      );
      res.json({ data, meta });
    } catch (err) {
      next(err);
    }
  },

  // Admin-only: GET /patients/by-doctor/:doctorId — every patient the given
  // doctor has seen (has at least one appointment with) in this org.
  async listByDoctor(req: Request, res: Response, next: NextFunction) {
    try {
      const pagination = parsePaginationQuery(req.query);
      const { data, meta } = await patientService.findAllByDoctor(
        req.auth!.organizationId,
        req.params.doctorId,
        pagination,
      );
      res.json({ data, meta });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const patient = await patientService.findById(req.params.id, req.auth!.organizationId, viewerOf(req));
      if (!patient) {
        throw new AppError("Patient not found", 404);
      }
      recordDemoAction(req.auth!.organizationId);
      res.json({ data: patient });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const patient = await patientService.update(req.params.id, req.auth!.organizationId, req.body, viewerOf(req));
      res.json({ data: patient });
    } catch (err) {
      next(err);
    }
  },
};
