import { z } from "zod";
import { toothCodeSchema } from "@/lib/tooth";

const TOOTH_SURFACE = z.enum(["mesial", "distal", "occlusal", "buccal", "lingual", "incisal", "whole"]);

// `supersedes` — the id of the current chart entry (same tooth/surface)
// this one replaces. Append-only: the service links the old row to the new
// one via supersededBy rather than mutating condition/status in place (see
// CLAUDE.md rule #6 and the model comment in schema.prisma).
export const createChartEntrySchema = z.object({
  toothNumber: toothCodeSchema,
  surface: TOOTH_SURFACE.optional(),
  condition: z.string().min(1),
  status: z.enum(["existing", "planned", "in_progress", "completed"]).optional(),
  encounterId: z.string().uuid().optional(),
  diagnosisId: z.string().uuid().optional(),
  treatmentPlanItemId: z.string().uuid().optional(),
  supersedes: z.string().uuid().optional(),
});

export const chartQuerySchema = z.object({
  tooth: z.string().optional(),
});
