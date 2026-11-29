import { z } from "zod";

export const GRANULARITIES = ["day", "week", "month"] as const;

// A local calendar date in the org's timezone; rejects impossible dates like 2026-02-31.
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected a YYYY-MM-DD date")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, "Invalid calendar date")
  .transform((value) => new Date(`${value}T00:00:00Z`));

export const analyticsQuerySchema = z.object({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  granularity: z.enum(GRANULARITIES).optional(),
  doctorId: z.string().uuid().optional(),
});

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
