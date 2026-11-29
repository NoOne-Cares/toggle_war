import { NextFunction, Request, Response } from "express";
import { AnalyticsScope, analyticsService } from "@/modules/analytics/analytics.service";
import { AnalyticsQuery } from "@/modules/analytics/analytics.validation";

type Report = (scope: AnalyticsScope, period: Awaited<ReturnType<typeof analyticsService.resolvePeriod>>) => Promise<unknown>;

// Every range-based report shares the same scope + period resolution.
function report(build: Report) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = res.locals.query as AnalyticsQuery;
      const organizationId = req.auth!.organizationId;
      const scope = analyticsService.resolveScope(
        organizationId,
        { userId: req.auth!.userId, roles: req.auth!.roles },
        query.doctorId,
      );
      const period = await analyticsService.resolvePeriod(organizationId, query);
      res.json({ data: await build(scope, period) });
    } catch (err) {
      next(err);
    }
  };
}

export const analyticsController = {
  async overview(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await analyticsService.overview(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  async myOverview(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await analyticsService.myOverview(req.auth!.organizationId, req.auth!.userId) });
    } catch (err) {
      next(err);
    }
  },

  async receivables(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await analyticsService.receivables(req.auth!.organizationId) });
    } catch (err) {
      next(err);
    }
  },

  summary: report(analyticsService.summary),
  highlights: report(analyticsService.highlights),
  revenue: report(analyticsService.revenue),
  appointments: report(analyticsService.appointments),
  patients: report(analyticsService.patients),
  treatments: report(analyticsService.treatments),
  doctors: report(analyticsService.doctors),
  lab: report(analyticsService.lab),
};
