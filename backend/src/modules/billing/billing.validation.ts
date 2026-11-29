import { z } from "zod";

const money = z.coerce.number().positive();

export const recordPaymentSchema = z.object({
  treatmentPlanId: z.string().uuid().optional(),
  type: z.enum(["payment", "refund"]).optional(),
  method: z.enum(["cash", "card", "upi", "bank_transfer", "insurance", "other"]).optional(),
  amount: money,
  notes: z.string().optional(),
});

export const balanceQuerySchema = z.object({
  treatmentPlanId: z.string().uuid().optional(),
});
