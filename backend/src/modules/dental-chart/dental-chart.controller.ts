import { NextFunction, Request, Response } from "express";
import { dentalChartService } from "@/modules/dental-chart/dental-chart.service";

export const dentalChartController = {
  async getChart(req: Request, res: Response, next: NextFunction) {
    try {
      const { tooth } = req.query;
      const chart = await dentalChartService.getCurrentChart(
        req.params.patientId,
        req.auth!.organizationId,
        typeof tooth === "string" ? tooth : undefined,
      );
      res.json({ data: chart });
    } catch (err) {
      next(err);
    }
  },

  async addEntry(req: Request, res: Response, next: NextFunction) {
    try {
      const entry = await dentalChartService.addChartEntry(
        req.params.patientId,
        req.auth!.organizationId,
        req.auth!.userId,
        req.body,
      );
      res.status(201).json({ data: entry });
    } catch (err) {
      next(err);
    }
  },

  async getToothHistory(req: Request, res: Response, next: NextFunction) {
    try {
      const history = await dentalChartService.getToothHistory(
        req.params.patientId,
        req.auth!.organizationId,
        req.params.tooth,
      );
      res.json({ data: history });
    } catch (err) {
      next(err);
    }
  },
};
