import { z } from "zod";

export const updateOrganizationStatusSchema = z.object({
  status: z.enum(["trial", "active", "suspended", "cancelled"]),
});

export const assignPlanSchema = z.object({
  planId: z.string().uuid(),
  // Omit for a grant that never expires.
  paidThrough: z.coerce.date().optional(),
});

export const extendTrialSchema = z.object({
  days: z.number().int().min(1).max(365),
});

export const setPricingRegionSchema = z.object({
  regionCode: z.string().min(1),
});

export type UpdateOrganizationStatusInput = z.infer<typeof updateOrganizationStatusSchema>;
